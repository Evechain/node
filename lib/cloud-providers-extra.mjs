import {
  parseJsonCredentials, jsonRequest, listFrom, region, plan, bytes, base64,
  hmac, digest, hex, googleAccessToken, awsRequest, xmlTags, xmlBlocks,
  ociRequest, azureAccessToken, xmlTopLevelItemBlocks
} from "./cloud-provider-helpers.mjs";
import {
  validateGitHubCodespacesToken,
  listGitHubCodespaces,
  createGitHubCodespace,
  getGitHubCodespace,
  actOnGitHubCodespace
} from "./github-codespaces.mjs";


async function kaggleRequest(method, payload, credentials) {
  const authorization = credentials.token ? "Bearer " + credentials.token : "Basic " + base64(credentials.username + ":" + credentials.key);
  const response = await fetch("https://api.kaggle.com/v1/" + method, {
    method: "POST",
    headers: { authorization, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Kaggle returned an unexpected response format."); }
  const apiCode = Number(data.code ?? data.error?.code);
  if (!response.ok || (Number.isFinite(apiCode) && apiCode >= 400)) {
    const status = Number.isFinite(apiCode) && apiCode >= 400 ? apiCode : response.status;
    const providerMessage = status === 401 || status === 403
      ? "Kaggle rejected this API key or notebook permission. Check the username, API key and notebook access."
      : status === 429
        ? "Kaggle rate limit or usage quota was reached. Wait before trying again."
        : status >= 500
          ? "Kaggle is temporarily unavailable. Try again later."
          : String(data.message || data.error?.message || data.error || "Kaggle API request failed.").slice(0, 240);
    throw Object.assign(new Error(providerMessage), {
      status,
      providerCode: String(data.error?.code || data.code || "").slice(0, 80) || null
    });
  }
  return data;
}


function normalizeKaggleSessionStatus(status) {
  if (typeof status === "number" && Number.isInteger(status)) {
    return ["QUEUED", "RUNNING", "COMPLETE", "ERROR", "CANCEL_REQUESTED", "CANCEL_ACKNOWLEDGED", "NEW_SCRIPT"][status] || "UNKNOWN";
  }
  const value = String(status ?? "UNKNOWN").trim().toUpperCase();
  return value || "UNKNOWN";
}

async function verifyKaggleIdentity(credentials) {
  const expectedUsername = credentials.username.trim();
  // Kaggle's DiagnosticsService.Hello returns the username belonging to the
  // supplied API credential. A notebook listing is not an identity endpoint:
  // profile results can include entries whose author is not the account owner.
  const identity = await kaggleRequest("api.v1.DiagnosticsService/Hello", {}, credentials);
  const authenticatedUsername = String(identity.userName || identity.username || "").trim();
  if (!authenticatedUsername) {
    throw new Error("Kaggle accepted the request but did not return the account username. Check the API token and try again.");
  }
  if (authenticatedUsername.toLowerCase() !== expectedUsername.toLowerCase()) {
    throw new Error(
      "This Kaggle API credential belongs to \"" + authenticatedUsername +
      "\", but the connected username is \"" + expectedUsername +
      "\". Enter the username shown on the Kaggle account that generated this token."
    );
  }
  return authenticatedUsername;
}

function parseKaggleNotebookRef(value, username) {
  const raw = String(value || "").trim()
    .replace(/^https?:\/\/(?:www\.)?kaggle\.com\/code\//i, "")
    .replace(/\/(?:edit|output|discussion)(?:[?#].*)?$/i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
  const match = /^([a-z0-9_-]{2,100})\/([a-z0-9_-]{2,120})$/i.exec(raw);
  if (!match) throw new Error("Select a Kaggle notebook using the owner/notebook-slug format.");
  if (match[1].toLowerCase() !== String(username).toLowerCase()) {
    throw new Error("For safety, Evechain can start or monitor only notebooks owned by the connected Kaggle account.");
  }
  return { owner: match[1], slug: match[2], ref: match[1] + "/" + match[2] };
}

function kaggleBatchSlotError(activeSessions = [], providerMessage = "", scan = null) {
  const active = activeSessions[0];
  const unresolved = Array.isArray(scan?.statusFailures) ? scan.statusFailures : [];
  const listingFailures = Array.isArray(scan?.listingFailures) ? scan.listingFailures : [];
  const unidentified = Array.isArray(scan?.unidentifiedKernels) ? scan.unidentifiedKernels : [];
  const detail = active
    ? " Eve identified the active notebook: " + active.title + " (" + active.status + "). Open it: " + active.url
    : scan && !scan.complete
      ? " Eve checked " + Number(scan.checked || 0) + " accessible notebooks across " +
        (Array.isArray(scan.groupsChecked) ? scan.groupsChecked.join(", ") : "the Kaggle notebook lists") +
        " but could not verify that every session is inactive." +
        (unidentified.length
          ? " Kaggle returned " + Number(scan.unidentifiedCount || unidentified.length) +
            " private notebook placeholder(s) without a usable owner/notebook slug (" +
            unidentified.slice(0, 3).map(item => item.title).join(", ") +
            "). Kaggle does not expose a queryable session reference for these entries."
          : "") +
        (unresolved.length
          ? " Status checks failed for: " + unresolved.slice(0, 3).map(item => item.title + " (" + item.ref + ")").join(", ") + "."
          : "") +
        (listingFailures.length
          ? " Notebook-list errors: " + listingFailures.slice(0, 2).map(item => item.group + ": " + item.message).join("; ") + "."
          : "") +
        (scan.truncated ? " The notebook listing reached its safety page limit before the scan was complete." : "")
      : " Kaggle reports an occupied batch CPU slot, but its documented notebook lists did not expose the session holding it.";
  const providerDetail = providerMessage
    ? " Kaggle returned: " + String(providerMessage).replace(/[\r\n\0]+/g, " ").slice(0, 180)
    : "";
  const guidance = " Eve will not create another notebook until the session check is conclusive. Open Kaggle's notebooks page, stop one unused CPU batch session if needed, then return to Evechain; Eve will check again automatically.";
  return Object.assign(
    new Error("Kaggle's only batch CPU session slot is occupied or could not be verified." + detail + providerDetail + guidance),
    {
      status: 409,
      code: scan && !scan.complete && !active
        ? "KAGGLE_BATCH_SLOT_UNVERIFIED"
        : "KAGGLE_BATCH_CPU_SLOT_BUSY",
      activeSessions,
      scan,
      manageSessionsUrl: "https://www.kaggle.com/code"
    }
  );
}

async function listKaggleActiveSessions(credentials, knownUsername) {
  const username = knownUsername || await verifyKaggleIdentity(credentials);
  const seenRefs = new Set();
  const activeSessions = [];
  const statusFailures = [];
  const listingFailures = [];
  const unidentifiedKernels = [];
  const groupsChecked = [];
  let pagesChecked = 0;
  let checked = 0;
  let truncated = false;
  let notFoundCount = 0;

  // PROFILE finds notebooks owned by the account. COLLABORATION and
  // RECENTLY_VIEWED also cover notebooks the account can run but does not own.
  // Kaggle exposes session status by notebook reference, not an account-wide
  // active-session listing, so inspect all supported user-scoped views.
  const views = [
    { group: "PROFILE", maxPages: 4, user: username },
    { group: "COLLABORATION", maxPages: 2 },
    { group: "RECENTLY_VIEWED", maxPages: 2 }
  ];

  for (const view of views) {
    groupsChecked.push(view.group);
    let pageToken = "";
    let viewHasMore = false;

    for (let page = 1; page <= view.maxPages; page += 1) {
      const request = {
        group: view.group,
        sortBy: "DATE_RUN",
        page,
        pageSize: 100,
        ...(view.user ? { user: view.user } : {}),
        ...(pageToken ? { pageToken } : {})
      };

      let data;
      try {
        data = await kaggleRequest("kernels.KernelsApiService/ListKernels", request, credentials);
      } catch (error) {
        listingFailures.push({
          group: view.group,
          status: Number(error?.status || 0) || null,
          message: String(error?.message || "Kaggle notebook listing failed.").replace(/[\r\n\0]+/g, " ").slice(0, 180)
        });
        viewHasMore = false;
        break;
      }

      pagesChecked += 1;
      const kernels = listFrom(data, ["kernels"]).flatMap(item => {
        const rawRef = String(item.ref || "").trim();
        const [refOwner = "", refSlug = ""] = rawRef.includes("/") ? rawRef.split("/", 2) : [];
        const resolvedOwner = String(refOwner || item.author || username).trim();
        const resolvedSlug = String(refSlug || item.slug || "").trim();
        const title = String(item.title || resolvedSlug || "[Private Notebook]");
        const validOwner = /^[a-z0-9_-]{2,100}$/i.test(resolvedOwner);
        const validSlug = /^[a-z0-9_-]{2,120}$/i.test(resolvedSlug) &&
          !/^(undefined|null)$/i.test(resolvedSlug);

        // Kaggle sometimes returns redacted private entries with no usable slug.
        // These cannot be queried through GetKernelSessionStatus; preserve them
        // as unresolved capacity evidence instead of querying owner/undefined.
        if (!validOwner || !validSlug) {
          unidentifiedKernels.push({
            group: view.group,
            title: title.slice(0, 120),
            owner: validOwner ? resolvedOwner : null,
            kernelId: item.id === undefined || item.id === null ? null : String(item.id).slice(0, 80)
          });
          return [];
        }

        const ref = resolvedOwner + "/" + resolvedSlug;
        if (seenRefs.has(ref)) return [];
        return [{
          ref,
          owner: resolvedOwner,
          slug: resolvedSlug,
          title,
          kernelType: String(item.kernelType || item.kernel_type || "").toLowerCase(),
          url: "https://www.kaggle.com/code/" + encodeURIComponent(resolvedOwner) + "/" + encodeURIComponent(resolvedSlug)
        }];
      });

      for (const kernel of kernels) seenRefs.add(kernel.ref);
      checked += kernels.length;

      for (let offset = 0; offset < kernels.length; offset += 10) {
        const batch = kernels.slice(offset, offset + 10);
        const results = await Promise.allSettled(batch.map(async kernel => {
          const result = await kaggleRequest("kernels.KernelsApiService/GetKernelSessionStatus", {
            userName: kernel.owner,
            kernelSlug: kernel.slug
          }, credentials);
          const status = normalizeKaggleSessionStatus(result.status);
          if (["QUEUED", "RUNNING", "CANCEL_REQUESTED"].includes(status)) {
            return { ...kernel, status };
          }
          if (status === "UNKNOWN") {
            throw Object.assign(new Error("Kaggle returned an unknown notebook session status."), {
              code: "KAGGLE_UNKNOWN_SESSION_STATUS"
            });
          }
          return null;
        }));

        for (let index = 0; index < results.length; index += 1) {
          const result = results[index];
          if (result.status === "fulfilled" && result.value) {
            activeSessions.push(result.value);
          } else if (result.status === "rejected") {
            const error = result.reason;
            if (Number(error?.status || 0) === 404) {
              notFoundCount += 1;
              continue;
            }
            const kernel = batch[index];
            statusFailures.push({
              ref: kernel.ref,
              title: kernel.title,
              url: kernel.url,
              status: Number(error?.status || 0) || null,
              message: String(error?.message || "Kaggle session status could not be checked.")
                .replace(/[\r\n\0]+/g, " ").slice(0, 180)
            });
          }
        }
        if (activeSessions.length) break;
      }

      if (activeSessions.length) break;
      pageToken = String(data.nextPageToken || data.next_page_token || "");
      viewHasMore = Boolean(pageToken);
      if (!viewHasMore) break;
      if (page === view.maxPages) truncated = true;
    }

    if (activeSessions.length) break;
    if (viewHasMore) truncated = true;
  }

  const complete = !truncated && listingFailures.length === 0 &&
    statusFailures.length === 0 && unidentifiedKernels.length === 0;
  return {
    checked,
    pagesChecked,
    groupsChecked,
    truncated,
    complete,
    activeSessions,
    statusFailures: statusFailures.slice(0, 20),
    listingFailures,
    unidentifiedKernels: unidentifiedKernels.slice(0, 20),
    unidentifiedCount: unidentifiedKernels.length,
    notFoundCount
  };
}
async function daytonaRequest(path, token, options = {}) {
  const requestUrl = "https://app.daytona.io/api" + path;
  const headers = {
    Authorization: "Bearer " + token,
    Accept: "application/json",
    ...(options.organizationId ? { "X-Daytona-Organization-ID": String(options.organizationId) } : {}),
    ...(options.body ? { "Content-Type": "application/json" } : {})
  };
  const response = await fetch(requestUrl, {
    method: options.method || "GET",
    headers,
    redirect: "manual",
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(options.timeoutMs || 60000)
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Daytona v0 returned an unexpected response format."); }

  if (response.status >= 300 && response.status < 400) {
    let redirectHost = null;
    try { redirectHost = new URL(response.headers.get("location") || "", requestUrl).host || null; } catch {}
    throw Object.assign(new Error(
      "Daytona v0 unexpectedly redirected " + path + (redirectHost ? " to " + redirectHost : "") +
      ". Evechain stopped the redirect to avoid forwarding your API key to another host."
    ), { status: response.status, endpoint: path, redirectHost });
  }

  if (!response.ok) {
    const errorObject = data.error && typeof data.error === "object" ? data.error : {};
    const providerCode = String(data.code || errorObject.code || data.error_code || "").slice(0, 80) || null;
    const detail = String(
      data.message || errorObject.message || data.detail ||
      (typeof data.error === "string" ? data.error : "") || providerCode || "Daytona API request failed."
    ).slice(0, 240);
    const requestId = response.headers.get("x-request-id") || response.headers.get("traceparent") || null;

    if (response.status === 401) {
      const compatibility = token.startsWith("dtn_")
        ? " This dtn_ credential is a Daytona v2 project key. The v0 API accepts it only when the key was created with 'Also allow this key on Daytona v0' enabled."
        : "";
      throw Object.assign(new Error(
        "Daytona v0 rejected the credential on " + path + " (401 Unauthorized). " +
        "Request target: https://app.daytona.io/api; Bearer authorization was attached. " +
        "Daytona response: " + detail + (providerCode ? " Code: " + providerCode + "." : "") +
        (requestId ? " Request reference: " + requestId + "." : "") + compatibility
      ), { status: 401, endpoint: path, providerCode, requestId });
    }

    if (response.status === 403) {
      const isClassAvailability = /\/organizations\/[^/]+\/available-sandbox-classes$/.test(path);
      const message = isClassAvailability
        ? "Daytona authenticated the organization API key but denied the available-sandbox-classes request (403 Forbidden). This is an organization access or catalogue restriction, not an invalid-key response. Check that the connected member/key can view the organization's available compute classes. Daytona response: " + detail
        : "Daytona authenticated the API key but denied " + path + " (403 Forbidden). " +
          "For sandbox creation/modification the key needs write:sandboxes; explicit deletion needs delete:sandboxes. Daytona response: " + detail;
      throw Object.assign(new Error(message), { status: 403, endpoint: path, providerCode });
    }
    if (response.status === 404) {
      throw Object.assign(new Error("The requested Daytona v0 sandbox or API resource was not found. " + detail), { status: 404, endpoint: path });
    }
    if (response.status === 429) {
      throw Object.assign(new Error("Daytona rate limit or usage quota was reached. Wait before trying again."), { status: 429, endpoint: path });
    }
    if (response.status >= 500) {
      throw Object.assign(new Error("Daytona v0 is temporarily unavailable. Try again later. " + detail), { status: response.status, endpoint: path });
    }
    throw Object.assign(new Error(detail), { status: response.status, endpoint: path, providerCode });
  }
  return data;
}

function isDaytonaV2Key(token) {
  return typeof token === "string" && token.startsWith("dtn_");
}

function daytonaCredentialShape(token) {
  return {
    keyType: isDaytonaV2Key(token) ? "v2-project" : "legacy",
    prefixMatches: isDaytonaV2Key(token),
    length: token.length,
    hasWhitespace: /\s/.test(token),
    hasEllipsis: token.includes("…") || /\.\.\./.test(token),
    asciiOnly: /^[\x21-\x7e]+$/.test(token)
  };
}

function daytonaItems(data, keys = ["items", "sandboxes", "images", "regions", "snapshots", "data"]) {
  if (Array.isArray(data)) return data;
  for (const key of keys) if (Array.isArray(data?.[key])) return data[key];
  return [];
}

async function daytonaV2Request(path, token, options = {}) {
  const headers = {
    Authorization: "Bearer " + token,
    accept: "application/json",
    ...(options.headers || {}),
    ...(options.body ? { "content-type": "application/json" } : {})
  };
  const requestUrl = "https://api.daytona.com" + path;
  const response = await fetch(requestUrl, {
    method: options.method || "GET",
    headers,
    redirect: "manual",
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(options.timeoutMs || 60000)
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; }
  catch {
    throw new Error("Daytona v2 returned an unexpected response. Check the API base URL and try again.");
  }
  if (!response.ok) {
    const providerErrors = Array.isArray(data.errors)
      ? data.errors.map(item => item?.message || item?.detail || item?.code).filter(Boolean).join("; ")
      : "";
    const errorObject = data.error && typeof data.error === "object" ? data.error : {};
    const detail = String(
      data.message || errorObject.message || data.detail ||
      (typeof data.error === "string" ? data.error : "") ||
      providerErrors || data.code || errorObject.code || ""
    ).slice(0, 260);
    const providerCode = String(data.code || errorObject.code || data.error_code || "").slice(0, 80) || null;
    const requestId = response.headers.get("x-request-id") ||
      response.headers.get("x-daytona-request-id") ||
      response.headers.get("traceparent") || null;
    if (response.status >= 300 && response.status < 400) {
      let redirectHost = null;
      try { redirectHost = new URL(response.headers.get("location") || "", requestUrl).host || null; } catch {}
      throw Object.assign(new Error(
        "Daytona v2 unexpectedly redirected " + path + (redirectHost ? " to " + redirectHost : "") +
        ". Evechain stopped the redirect to avoid forwarding your Bearer credential to a different host. Check Daytona's API status and endpoint routing."
      ), { status: response.status, endpoint: path, redirectHost });
    }
    if (response.status === 401) {
      const explanation = detail
        ? "Daytona's response: " + detail
        : "Daytona did not include an authentication detail in its response.";
      const shape = daytonaCredentialShape(token);
      const transport = "Evechain request diagnostics: HTTPS host api.daytona.com; GET " + path +
        "; Authorization Bearer header attached; credential type " + shape.keyType +
        "; length " + shape.length +
        "; prefix check " + (shape.prefixMatches ? "passed" : "failed") +
        "; whitespace " + (shape.hasWhitespace ? "present" : "none") +
        "; ellipsis/mask " + (shape.hasEllipsis ? "detected" : "not detected") +
        "; printable ASCII " + (shape.asciiOnly ? "yes" : "no") + ".";
      throw Object.assign(new Error(
        "Daytona v2 rejected the credential on " + path + " (401 Unauthorized). " +
        explanation + (providerCode ? " Code: " + providerCode + "." : "") +
        (requestId ? " Request reference: " + requestId + "." : "") +
        " " + transport +
        " Evechain will not ask you to regenerate the key until the response is diagnosed."
      ), { status: 401, providerCode, requestId, endpoint: path, credentialShape: shape });
    }
    if (response.status === 403) {
      const code = String(data.code || data.error?.code || "");
      const message = /FEATURE_NOT_ENABLED/i.test(code + " " + detail)
        ? "Daytona accepted the v2 API key, but Linux sandbox access is not enabled for this organization. Enable Linux sandboxes in the Daytona dashboard or ask the organization owner."
        : "Daytona authenticated the project credential but denied this operation. Confirm the connected user or key has the required sandbox permissions. " + (detail || "The project or organization role may restrict this operation.");
      throw Object.assign(new Error(message), { status: 403, providerCode: code || null });
    }
    if (response.status === 404) {
      throw Object.assign(new Error(detail || "The requested Daytona v2 resource was not found."), { status: 404 });
    }
    if (response.status === 429) {
      throw Object.assign(new Error("Daytona v2 rate limit or project usage quota was reached. Wait before retrying."), { status: 429 });
    }
    if (response.status >= 500) {
      throw Object.assign(new Error("Daytona v2 is temporarily unavailable. Try again later."), { status: response.status });
    }
    throw Object.assign(new Error(detail || "Daytona v2 API request failed."), { status: response.status });
  }
  return data;
}

function normalizeDaytonaV2Sandbox(item) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || item.sandbox_id || item.sandboxId || "").trim();
  if (!id) return null;
  const resources = item.resources || {};
  const cpu = Number(resources.cpu ?? item.cpu ?? NaN);
  const memory = Number(
    resources.memory ?? item.memory ?? (Number.isFinite(Number(item.memory_mib)) ? Number(item.memory_mib) / 1024 : NaN)
  );
  const disk = Number(
    resources.disk ?? item.disk ?? (Number.isFinite(Number(item.disk_mib)) ? Number(item.disk_mib) / 1024 : NaN)
  );
  const image = item.image || item.image_ref || item.image_name || item.imageName || null;
  return {
    id,
    name: String(item.name || item.labels?.name || id).slice(0, 120),
    status: String(item.status || item.state || "unknown").toLowerCase(),
    snapshot: image,
    sandboxClass: item.sandbox_class || item.sandboxClass || item.class || "linux",
    region: item.region || item.region_id || item.regionId || item.target || null,
    cpu: Number.isFinite(cpu) ? cpu : null,
    vcpus: Number.isFinite(cpu) ? cpu * 2 : null,
    memory: Number.isFinite(memory) ? memory : null,
    disk: Number.isFinite(disk) ? disk : null,
    createdAt: item.created_at || item.createdAt || null,
    updatedAt: item.updated_at || item.updatedAt || null
  };
}

async function getDaytonaV2CurrentApiKey(token) {
  let data;
  try {
    data = await daytonaV2Request("/api-keys/current", token);
  } catch (introspectionError) {
    if (Number(introspectionError?.status || 0) !== 401) throw introspectionError;

    // The current-key route is documented, but keep credential verification
    // independent from metadata introspection. Some Daytona deployments may
    // reject introspection while still accepting the same project key for
    // sandbox operations. A successful read proves the bearer key is valid
    // for this project; write/delete scopes are then checked by the operation.
    try {
      await listDaytonaV2Sandboxes(token);
      return {
        id: null,
        name: null,
        projectId: null,
        projectName: null,
        organizationId: null,
        organizationName: null,
        keyPrefix: "dtn_",
        keySuffix: null,
        projectPermissions: [],
        createdAt: null,
        expiresAt: null,
        lastUsedAt: null,
        revokedAt: null,
        introspectionUnavailable: true,
        introspectionError: String(introspectionError.message || "Daytona rejected key introspection.")
      };
    } catch (sandboxError) {
      const sandboxMessage = String(sandboxError?.message || "Sandbox access probe failed.");
      const bothUnauthorized =
        Number(sandboxError?.status || 0) === 401 &&
        Number(introspectionError?.status || 0) === 401;
      if (bothUnauthorized) {
        const shape = introspectionError.credentialShape || sandboxError.credentialShape || daytonaCredentialShape(token);
        const transport = "Evechain request diagnostics: HTTPS host api.daytona.com; Authorization Bearer header attached; credential type " +
          shape.keyType + "; length " + shape.length + "; dtn_ prefix " +
          (shape.prefixMatches ? "passed" : "failed") + "; whitespace " +
          (shape.hasWhitespace ? "present" : "none") + "; ellipsis/mask " +
          (shape.hasEllipsis ? "detected" : "not detected") + "; printable ASCII " +
          (shape.asciiOnly ? "yes" : "no") + ".";
        throw Object.assign(new Error(
          "Daytona rejected this project key on both /api-keys/current and /sandboxes/search (401 Unauthorized). " +
          "This is an authentication failure, not a permission-scope failure. Confirm the key was created under Project API Keys after selecting the intended project; an Organization API Key is a different credential and cannot authenticate project sandbox requests. Paste the full one-time dtn_… secret from the creation dialog, not the masked key_prefix shown in the list. Also confirm the key has not expired or been revoked. " +
          transport
        ), { status: 401, endpoint: "/api-keys/current", sandboxProbeStatus: 401, credentialShape: shape });
      }
      throw sandboxError;
    }
  }

  const projectPermissions = Array.isArray(data.project_permissions)
    ? data.project_permissions.map(value => String(value))
    : [];
  const context = data.context && typeof data.context === "object" ? data.context : {};
  const keyPrefix = typeof data.key_prefix === "string" ? data.key_prefix : null;
  const keySuffix = typeof data.key_suffix === "string" ? data.key_suffix : null;
  const revokedAt = data.revoked_at || null;
  const expiresAt = data.expires_at || null;
  if (revokedAt) {
    throw Object.assign(new Error("Daytona recognizes this project key, but its introspection record says it was revoked."), { status: 401 });
  }
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
    throw Object.assign(new Error("Daytona recognizes this project key, but its introspection record says it has expired."), { status: 401 });
  }
  return {
    id: data.id || null,
    name: data.name || null,
    projectId: data.project_id || null,
    projectName: context.project_name || null,
    organizationId: context.org_id || null,
    organizationName: context.org_name || null,
    keyPrefix,
    keySuffix,
    projectPermissions,
    createdAt: data.created_at || null,
    expiresAt,
    lastUsedAt: data.last_used_at || null,
    revokedAt,
    introspectionUnavailable: false
  };
}

function daytonaV2CanReadSandboxes(apiKey) {
  const permissions = new Set(apiKey?.projectPermissions || []);
  return permissions.has("read:sandboxes") || permissions.has("write:sandboxes");
}

function daytonaV2CanWriteSandboxes(apiKey) {
  return new Set(apiKey?.projectPermissions || []).has("write:sandboxes");
}

function daytonaV2CanReadImages(apiKey) {
  return new Set(apiKey?.projectPermissions || []).has("read:images") ||
    new Set(apiKey?.projectPermissions || []).has("write:images");
}

async function listDaytonaV2Sandboxes(token) {
  const data = await daytonaV2Request("/sandboxes/search?limit=100", token);
  return daytonaItems(data, ["items", "sandboxes", "data"])
    .map(normalizeDaytonaV2Sandbox)
    .filter(Boolean);
}

async function listDaytonaV2Regions(token) {
  const data = await daytonaV2Request("/regions", token);
  const regions = daytonaItems(data, ["items", "regions", "data"])
    .map(normalizeDaytonaRegion)
    .filter(Boolean);
  if (!regions.length) {
    throw new Error("Daytona v2 authenticated the key but returned no regions available to this organization.");
  }
  return regions;
}

function normalizeDaytonaV2Image(item, regions) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || item.name || "").trim();
  const name = String(item.name || item.id || "").trim();
  if (!id || !name) return null;
  const regionIds = Array.isArray(item.region_ids) ? item.region_ids.map(String) :
    Array.isArray(item.regionIds) ? item.regionIds.map(String) :
    item.region_id || item.regionId ? [String(item.region_id || item.regionId)] : [];
  const availableRegions = regionIds.length
    ? regionIds.map(regionId => regions.find(region => region.id === regionId)).filter(Boolean)
    : [];
  return {
    id,
    snapshot: name,
    name: name + (item.default === true ? " · Default Linux image" : ""),
    general: item.platform === true,
    state: String(item.status || "unknown").toLowerCase(),
    sandboxClass: String(item.class || item.sandbox_class || item.sandboxClass || "").toLowerCase(),
    regionIds,
    regions: availableRegions,
    cpu: null,
    memoryGb: null,
    diskGb: null,
    errorReason: item.error || null,
    default: item.default === true,
    platform: item.platform === true,
    imageId: String(item.id || "")
  };
}

async function listDaytonaV2ImageSearch(token, platform) {
  const images = [];
  const seenCursors = new Set();
  let cursor = null;

  for (let page = 0; page < 20; page += 1) {
    const url = new URL("https://api.daytona.com/images/search");
    url.searchParams.set("platform", platform);
    url.searchParams.set("class", "linux");
    url.searchParams.set("status", "ready");
    url.searchParams.set("limit", "200");
    if (cursor) url.searchParams.set("cursor", cursor);

    const response = await daytonaV2Request(url.pathname + url.search, token);
    images.push(...daytonaItems(response, ["images", "items", "data"]));

    const nextCursor = response.next_cursor || response.nextCursor || null;
    if (!nextCursor) return images;
    const normalizedCursor = String(nextCursor);
    if (seenCursors.has(normalizedCursor)) {
      throw new Error("Daytona repeated an image-search cursor. The image catalogue could not be read safely.");
    }
    seenCursors.add(normalizedCursor);
    cursor = normalizedCursor;
  }

  throw new Error("Daytona returned too many image-search pages. Narrow the image catalogue and retry.");
}

async function listDaytonaV2Images(token, regions) {
  const responses = await Promise.allSettled([
    listDaytonaV2ImageSearch(token, "true"),
    listDaytonaV2ImageSearch(token, "false")
  ]);
  const images = new Map();
  let accessDenied = false;
  for (const response of responses) {
    if (response.status !== "fulfilled") {
      const status = Number(response.reason?.status || 0);
      if (status === 401) throw response.reason;
      if (status === 403) { accessDenied = true; continue; }
      throw response.reason;
    }
    for (const item of response.value) {
      const image = normalizeDaytonaV2Image(item, regions);
      if (!image || image.state !== "ready" || image.sandboxClass !== "linux") continue;
      images.set(image.id, image);
    }
  }
  if (!images.size && accessDenied) {
    throw new Error("The Daytona v2 credential is valid, but it cannot read the Linux image catalogue. Grant your connected user or key read:images access.");
  }
  return [...images.values()].sort((a, b) => Number(b.default) - Number(a.default));
}

async function listDaytonaV2ImageCatalog(token) {
  let regions = [];
  try {
    regions = await listDaytonaV2Regions(token);
  } catch (error) {
    const status = Number(error?.status || 0);
    if (status !== 403 && status !== 404) throw error;
  }

  const images = await listDaytonaV2Images(token, regions);
  // The image API's region_ids are authoritative. If a project key cannot
  // list the region catalogue, retain only region IDs explicitly advertised
  // by each image; never assume an image is available everywhere.
  const regionMap = new Map(regions.map(region => [region.id, region]));
  for (const image of images) {
    for (const regionId of image.regionIds) {
      if (!regionMap.has(regionId)) regionMap.set(regionId, { id: regionId, name: regionId });
    }
  }
  const allRegions = [...regionMap.values()];
  return {
    regions: allRegions,
    images: images.map(image => ({
      ...image,
      regions: image.regionIds.map(regionId => regionMap.get(regionId)).filter(Boolean)
    }))
  };
}

async function catalogDaytonaV2(token, options = {}) {
  const oauthSession = options.daytonaAuthMethod === "oauth";
  const apiKey = oauthSession ? {
    name: null,
    projectId: options.projectId || null,
    projectName: options.projectName || null,
    organizationId: options.organizationId || null,
    organizationName: options.organizationName || null,
    projectPermissions: [],
    introspectionUnavailable: true
  } : await getDaytonaV2CurrentApiKey(token);
  let canReadSandboxes = oauthSession || apiKey.introspectionUnavailable || daytonaV2CanReadSandboxes(apiKey);
  // Project tokens inherit the signed-in user's permissions. Daytona checks
  // create, update and delete permissions on the actual mutation requests.
  const canWriteSandboxes = oauthSession || daytonaV2CanWriteSandboxes(apiKey);
  const canReadImages = oauthSession || apiKey.introspectionUnavailable || daytonaV2CanReadImages(apiKey);
  let sandboxes = [];
  let sandboxCatalogError = null;
  if (canReadSandboxes) {
    try {
      sandboxes = await listDaytonaV2Sandboxes(token);
    } catch (error) {
      canReadSandboxes = false;
      sandboxCatalogError = error instanceof Error ? error.message : String(error);
    }
  } else {
    sandboxCatalogError = "This key has no read:sandboxes or write:sandboxes permission. Grant write:sandboxes to create and manage sandboxes.";
  }

  let imageCatalog = { regions: [], images: [] };
  let imageCatalogError = null;
  if (canReadImages) {
    try {
      imageCatalog = await listDaytonaV2ImageCatalog(token);
    } catch (error) {
      imageCatalogError = error instanceof Error ? error.message : String(error);
    }
  } else {
    imageCatalogError = "This key does not include read:images. Grant read:images to list the project's boot images.";
  }

  const snapshots = imageCatalog.images;
  const regions = imageCatalog.regions;
  return {
    apiVersion: "v2",
    account: {
      account: apiKey.organizationName || "Authorized Daytona organization",
      project: apiKey.projectName || "Daytona project",
      projectId: apiKey.projectId || null,
      organizationId: apiKey.organizationId || null,
      sandboxAccess: canReadSandboxes,
      apiVersion: "v2"
    },
    keyName: apiKey.name,
    keyPrefix: apiKey.keyPrefix,
    keySuffix: apiKey.keySuffix,
    projectPermissions: oauthSession ? null : apiKey.projectPermissions,
    keyExpiresAt: apiKey.expiresAt,
    keyLastUsedAt: apiKey.lastUsedAt,
    introspectionUnavailable: apiKey.introspectionUnavailable,
    authMethod: oauthSession ? "daytona-oauth" : "api-key",
    introspectionWarning: oauthSession
      ? "Connected through Daytona sign-in. Short-lived project tokens inherit your Daytona user's permissions; Daytona checks access on every operation."
      : apiKey.introspectionUnavailable
        ? "Daytona accepted this key for sandbox access but rejected the optional current-key metadata endpoint. Evechain will verify permissions through the actual operations."
        : null,
    createAllowed: canWriteSandboxes && snapshots.length > 0 && !imageCatalogError,
    canCreateSandbox: canWriteSandboxes && snapshots.length > 0 && !imageCatalogError,
    canDeleteSandbox: oauthSession ? null : !apiKey.introspectionUnavailable &&
      new Set(apiKey.projectPermissions || []).has("delete:sandboxes"),
    resourceType: "sandboxes",
    sandboxes,
    snapshots,
    images: snapshots,
    regions,
    linuxVmRegions: regions.map(region => ({ regionId: region.id })),
    sandboxCatalogError,
    imageCatalogError,
    plans: snapshots.map(item => ({
      id: item.id,
      name: item.name,
      snapshot: item.snapshot,
      regions: item.regions.map(region => region.name).join(", "),
      vcpus: null,
      memoryGb: null,
      diskGb: null
    })),
    defaultImageAvailable: snapshots.some(image => image.default),
    createAvailable: canWriteSandboxes && snapshots.length > 0
  };
}
async function createDaytonaV2Sandbox(token, request = {}, options = {}) {
  const imageName = String(request.snapshot || request.image || "").trim();
  const target = String(request.target || request.region || "").trim();
  if (!imageName || !target) {
    throw new Error("Choose a ready Daytona v2 Linux image and a region where the image is available.");
  }
  if (options.daytonaAuthMethod !== "oauth") {
    const apiKey = await getDaytonaV2CurrentApiKey(token);
    if (!apiKey.introspectionUnavailable && !daytonaV2CanWriteSandboxes(apiKey)) {
      throw Object.assign(new Error(
        "Daytona authenticated this project key, but it does not have write:sandboxes. Add that permission to create and manage sandboxes."
      ), { status: 403 });
    }
    if (!apiKey.introspectionUnavailable && !daytonaV2CanReadImages(apiKey)) {
      throw Object.assign(new Error(
        "Daytona authenticated this project key, but it does not have read:images. Add that permission so Evechain can verify the selected Linux boot image."
      ), { status: 403 });
    }
  }
  const { regions, images } = await listDaytonaV2ImageCatalog(token);
  const selectedRegion = regions.find(region => region.id === target);
  if (!selectedRegion) {
    throw new Error("The selected Daytona v2 region is no longer available. Refresh the catalogue.");
  }
  const selectedImage = images.find(image =>
    image.snapshot === imageName || image.imageId === imageName || image.id === imageName
  );
  if (!selectedImage) {
    throw new Error("The selected Daytona v2 Linux image is no longer available to this project. Refresh the image list; no sandbox was created.");
  }
  if (!selectedImage.regions.some(region => region.id === target)) {
    throw new Error("The selected Daytona v2 Linux image is not available in region " + target + ". Choose one of the regions shown for this image; no sandbox was created.");
  }

  const name = "evechain-" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  const body = {
    name,
    idempotency_key: name,
    image: selectedImage.imageId || selectedImage.id,
    region_id: target,
    persistent: true,
    lifecycle_policy: {
      idle_expiry_seconds: 3600,
      on_idle_timeout: "pause"
    },
    wait_seconds: 0
  };
  const created = await daytonaV2Request("/sandboxes", token, {
    method: "POST",
    timeoutMs: 70000,
    body
  });
  const sandbox = normalizeDaytonaV2Sandbox(created.sandbox || created.data || created);
  if (!sandbox?.id) {
    throw new Error("Daytona v2 accepted the sandbox request but did not return a sandbox ID.");
  }
  return {
    sandbox,
    accepted: true,
    image: selectedImage.snapshot,
    target,
    persistent: true,
    message: "Daytona v2 created a persistent Linux sandbox in " + target + ". Its idle policy pauses it after 60 minutes without activity; resume preserves the filesystem and memory state."
  };
}

async function daytonaV2SandboxAction(token, action, sandboxId) {
  const id = validateDaytonaSandboxId(sandboxId);
  const base = "/sandboxes/" + encodeURIComponent(id);
  if (action === "sandboxStatus") {
    const data = await daytonaV2Request(base, token);
    return normalizeDaytonaV2Sandbox(data.sandbox || data.data || data);
  }
  if (action === "deleteSandbox") {
    await daytonaV2Request(base, token, { method: "DELETE" });
    return { id, deleted: true };
  }
  const suffix = action === "pauseSandbox" ? "/pause" :
    action === "resumeSandbox" ? "/resume" :
    action === "stopSandbox" ? "/stop" : "/start";
  await daytonaV2Request(base + suffix, token, { method: "POST", timeoutMs: 70000 });
  const data = await daytonaV2Request(base, token);
  return normalizeDaytonaV2Sandbox(data.sandbox || data.data || data);
}

function normalizeDaytonaSandbox(item) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || item.sandbox_id || item.sandboxId || "").trim();
  if (!id) return null;
  const resources = item.resources || item.resource_config || {};
  return {
    id,
    name: String(item.name || item.id || "Daytona sandbox").slice(0, 120),
    status: String(item.state || item.status || "unknown").toLowerCase(),
    snapshot: item.snapshot || item.image || item.image_name || null,
    sandboxClass: item.sandboxClass || item.sandbox_class || item.class || null,
    region: item.target || item.region || item.region_id || null,
    cpu: resources.cpu ?? item.cpu ?? null,
    vcpus: resources.cpu ?? item.cpu ?? null,
    memory: resources.memory ?? item.memory ?? null,
    disk: resources.disk ?? item.disk ?? null,
    createdAt: item.createdAt || item.created_at || null,
    updatedAt: item.updatedAt || item.updated_at || null
  };
}

async function listDaytonaSandboxes(token) {
  const data = await daytonaRequest("/sandbox", token);
  const values = Array.isArray(data) ? data :
    Array.isArray(data.items) ? data.items :
    Array.isArray(data.sandboxes) ? data.sandboxes :
    Array.isArray(data.data) ? data.data : [];
  return values.map(normalizeDaytonaSandbox).filter(Boolean);
}

function normalizeDaytonaRegion(item) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || item.regionId || item.region_id || "").trim();
  if (!id) return null;
  return { id, name: String(item.name || item.displayName || item.display_name || id) };
}

async function listDaytonaRegions(token) {
  const responses = await Promise.allSettled([
    daytonaRequest("/regions", token),
    daytonaRequest("/shared-regions", token)
  ]);
  const regions = new Map();
  for (const response of responses) {
    if (response.status !== "fulfilled") continue;
    const data = response.value;
    const values = Array.isArray(data) ? data :
      Array.isArray(data.items) ? data.items :
      Array.isArray(data.regions) ? data.regions :
      Array.isArray(data.data) ? data.data : [];
    for (const item of values) {
      const region = normalizeDaytonaRegion(item);
      if (region) regions.set(region.id, region);
    }
  }
  if (!regions.size) {
    const failed = responses.find(item => item.status === "rejected");
    if (failed) throw failed.reason;
    throw new Error("Daytona did not return any regions available to this organization.");
  }
  return [...regions.values()];
}

function listDaytonaOrganizationItems(data) {
  return Array.isArray(data) ? data :
    Array.isArray(data.items) ? data.items :
    Array.isArray(data.organizations) ? data.organizations :
    Array.isArray(data.data) ? data.data : [];
}

async function listDaytonaOrganizations(token) {
  // The official v0 endpoint accepts an organization API key directly and
  // returns the organizations available to that credential.
  const data = await daytonaRequest("/organizations", token);
  const organizations = listDaytonaOrganizationItems(data)
    .map(item => ({
      id: String(item?.id || item?.organizationId || item?.organization_id || "").trim(),
      name: String(item?.name || item?.displayName || "Daytona organization"),
      defaultRegionId: item?.defaultRegionId || item?.default_region_id || null
    }))
    .filter(item => item.id);
  if (!organizations.length) {
    throw new Error("Daytona authenticated the request but returned no organizations for this API key.");
  }
  return organizations;
}

async function getDaytonaV0CurrentApiKey(token, organizations) {
  const candidates = organizations.length ? organizations : [null];
  let lastError = null;
  for (const organization of candidates) {
    try {
      const key = await daytonaRequest("/api-keys/current", token, {
        organizationId: organization?.id
      });
      return { key, organization };
    } catch (error) {
      lastError = error;
      if (![401, 403, 404].includes(Number(error?.status || 0))) throw error;
    }
  }
  throw lastError || new Error("Daytona did not return the current API key details.");
}

async function listDaytonaLinuxVmRegions(token, organizations = null) {
  // Daytona tracks VM-class quota per organization and region. A published
  // snapshot alone is not enough to prove that this organization can create
  // Linux VMs. Reuse the exact organization list already verified for this key.
  const resolvedOrganizations = organizations || await listDaytonaOrganizations(token);

  const checks = await Promise.allSettled(resolvedOrganizations.map(async organization => {
    const data = await daytonaRequest(
      "/organizations/" + encodeURIComponent(organization.id) + "/available-sandbox-classes",
      token
    );
    const values = listDaytonaOrganizationItems(data);
    return values
      .filter(item => String(item?.sandboxClass || item?.sandbox_class || "").toLowerCase() === "linux-vm")
      .map(item => ({
        regionId: String(item.regionId || item.region_id || "").trim(),
        organizationId: organization.id,
        organizationName: organization.name
      }))
      .filter(item => item.regionId);
  }));

  const available = new Map();
  let accessibleOrganizations = 0;
  for (let index = 0; index < checks.length; index += 1) {
    const check = checks[index];
    if (check.status === "rejected") {
      const status = Number(check.reason?.status || 0);
      if (status === 401 || status === 403 || status === 404) continue;
      throw check.reason;
    }
    accessibleOrganizations += 1;
    for (const item of check.value) {
      available.set(item.regionId, item);
    }
  }
  if (!accessibleOrganizations) {
    const denied = checks.find(item => item.status === "rejected");
    const detail = denied?.reason instanceof Error ? denied.reason.message : "Daytona denied the available-sandbox-classes request.";
    throw new Error(
      "Daytona authenticated the organization API key and organization, but did not allow Evechain to inspect available sandbox classes. " +
      "The credential remains valid; this is a separate organization access/catalogue restriction. " + detail
    );
  }
  return [...available.values()];
}

function normalizeDaytonaSnapshot(item) {
  if (!item || typeof item !== "object") return null;
  const name = String(item.name || item.id || "").trim();
  if (!name) return null;
  const regionIds = Array.isArray(item.regionIds) ? item.regionIds :
    Array.isArray(item.region_ids) ? item.region_ids : [];
  return {
    id: name,
    snapshot: name,
    name: name.replace(/^daytona-vm-/, "").replaceAll("-", " ").replace(/^./, value => value.toUpperCase()) + " Linux VM",
    general: item.general === true,
    state: String(item.state || "unknown").toLowerCase(),
    sandboxClass: String(item.sandboxClass || item.sandbox_class || "").toLowerCase(),
    regionIds: regionIds.map(String),
    cpu: Number.isFinite(Number(item.cpu)) ? Number(item.cpu) : null,
    memoryGb: Number.isFinite(Number(item.mem ?? item.memory)) ? Number(item.mem ?? item.memory) : null,
    diskGb: Number.isFinite(Number(item.disk)) ? Number(item.disk) : null,
    errorReason: item.errorReason || item.error_reason || null
  };
}

async function listDaytonaSnapshots(token, availableRegions = null, linuxVmRegions = null) {
  const data = await daytonaRequest("/snapshots?limit=200", token);
  const values = Array.isArray(data) ? data :
    Array.isArray(data.items) ? data.items :
    Array.isArray(data.snapshots) ? data.snapshots :
    Array.isArray(data.data) ? data.data : [];
  const regionIds = new Set((availableRegions || []).map(region => region.id));
  const vmQuotaRegions = new Set((linuxVmRegions || []).map(region => region.regionId));
  return values
    .map(normalizeDaytonaSnapshot)
    .filter(snapshot => snapshot &&
      snapshot.sandboxClass === "linux-vm" &&
      snapshot.state === "active" &&
      snapshot.regionIds.some(regionId => regionIds.has(regionId) && vmQuotaRegions.has(regionId)))
    .map(snapshot => ({
      ...snapshot,
      regions: snapshot.regionIds
        .filter(regionId => regionIds.has(regionId) && vmQuotaRegions.has(regionId))
        .map(regionId => availableRegions.find(region => region.id === regionId))
        .filter(Boolean)
    }));
}

function validateDaytonaSandboxId(value) {
  const id = String(value || "").trim();
  if (!/^[a-zA-Z0-9_-]{4,160}$/.test(id)) {
    throw new Error("Enter a valid Daytona sandbox ID.");
  }
  return id;
}

export const EXTRA_PROVIDERS = {
  daytona: {
    name: "Daytona",
    credentialFormat: "token",
    credentialHint: "Recommended: connect with Daytona's official sign-in flow. Evechain exchanges your OIDC session for short-lived, project-scoped tokens that inherit your Daytona user's project permissions; no permanent project API key is created. Manual project API keys remain available as a fallback. Security: write:sandboxes also allows sandbox secret mounts, so apply host allowlists to organization secrets.",
    documentationUrl: "https://www.daytona.io/docs/api-keys",
    catalogMode: "sandboxes",
    parseCredentials(raw) {
      const token = String(raw || "").trim();
      if (token.length < 12 || token.length > 8192) {
        throw new Error("The Daytona API key is incomplete or exceeds the accepted length. Paste the full secret from Daytona's one-time key creation dialog.");
      }
      if (/\s/.test(token)) {
        throw new Error("The Daytona API key contains whitespace inside the token. Leading and trailing spaces are ignored; paste the secret as one uninterrupted value without line breaks or labels.");
      }
      if (token.startsWith("dtn_") && (token.length < 24 || token.includes("…") || /\.\.\./.test(token))) {
        throw new Error("This looks like a masked Daytona key-list prefix, not the secret. Copy the full dtn_… token from the one-time Project API Key creation dialog. The masked key_prefix cannot authenticate API requests.");
      }
      if (token.startsWith("dtn_") && !/^[\x21-\x7e]+$/.test(token)) {
        throw new Error("The Daytona v2 key contains non-ASCII or invisible characters. Copy the token again directly from the one-time creation dialog; Evechain will not silently alter it.");
      }
      return token;
    },
    async validate(token, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") {
        // catalogDaytonaV2 performs the single authenticated introspection
        // and returns the account metadata and permission state together with
        // the v2 catalogue. Avoid calling /api-keys/current twice per inspect.
        return { apiVersion: "v2" };
      }

      const organizations = await listDaytonaOrganizations(token);
      const current = await getDaytonaV0CurrentApiKey(token, organizations);
      const organization = current.organization || organizations[0] || null;
      if (organization && options && typeof options === "object") {
        // inspectProvider passes the same options object to validate and catalog.
        // Reuse this authenticated organization instead of doing another discovery
        // request and accidentally choosing a different org when the user belongs
        // to more than one.
        options.organization = organization;
      }
      const key = current.key || {};
      const permissions = Array.isArray(key.permissions)
        ? key.permissions.map(String)
        : Array.isArray(key.scopes)
          ? key.scopes.map(String)
          : [];
      if (options && typeof options === "object") options.keyPermissions = permissions;
      const expiresAt = key.expiresAt || key.expires_at || null;
      if (key.revokedAt || key.revoked_at) {
        throw Object.assign(new Error("Daytona recognized this organization API key but reports that it has been revoked."), { status: 401 });
      }
      if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
        throw Object.assign(new Error("Daytona recognized this organization API key but reports that it has expired."), { status: 401 });
      }
      return {
        account: {
          account: organization?.name || "Authorized Daytona organization",
          organizationId: organization?.id || key.organizationId || key.organization_id || null,
          defaultRegionId: organization?.defaultRegionId || null,
          apiVersion: "v0"
        },
        apiVersion: "v0",
        organizationId: organization?.id || key.organizationId || key.organization_id || null,
        keyName: key.name || null,
        permissions,
        keyExpiresAt: expiresAt,
        keyCreatedAt: key.createdAt || key.created_at || null,
        keyLastUsedAt: key.lastUsedAt || key.last_used_at || null,
        sandboxAccess: true
      };
    },
    async catalog(token, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") return catalogDaytonaV2(token, options);
      const [sandboxes, regions] = await Promise.all([
        listDaytonaSandboxes(token),
        listDaytonaRegions(token)
      ]);
      const organizations = options.organization
        ? [options.organization]
        : await listDaytonaOrganizations(token);

      // Authentication and sandbox inventory have succeeded at this point.
      // Quota visibility is a separate optional permission. Do not turn a valid
      // API key into a failed connection when this secondary preflight returns
      // 403; show the restriction and keep resource creation disabled until
      // Daytona confirms where Linux VM sandboxes are available.
      let linuxVmRegions = [];
      let sandboxClassAvailabilityError = null;
      try {
        linuxVmRegions = await listDaytonaLinuxVmRegions(token, organizations);
      } catch (error) {
        sandboxClassAvailabilityError = error instanceof Error
          ? error.message
          : "Daytona did not return Linux VM class availability.";
      }

      let snapshots = [];
      let snapshotCatalogError = null;
      try {
        snapshots = await listDaytonaSnapshots(token, regions, linuxVmRegions);
      } catch (error) {
        snapshotCatalogError = error instanceof Error
          ? error.message
          : "Daytona's snapshot catalogue could not be loaded.";
      }

      const permissions = Array.isArray(options.keyPermissions) ? options.keyPermissions : [];
      return {
        apiVersion: "v0",
        resourceType: "sandboxes",
        sandboxes,
        snapshots,
        regions,
        linuxVmRegions,
        sandboxClassAvailabilityError,
        snapshotCatalogError,
        permissions,
        canCreateSandbox: permissions.includes("write:sandboxes") &&
          snapshots.length > 0 && !sandboxClassAvailabilityError && !snapshotCatalogError,
        canDeleteSandbox: permissions.includes("delete:sandboxes"),
        plans: snapshots.map(item => ({
          id: item.id,
          name: item.name,
          snapshot: item.snapshot,
          regions: item.regions.map(region => region.name).join(", "),
          vcpus: item.cpu,
          memoryGb: item.memoryGb,
          diskGb: item.diskGb
        }))
      };
    },
    async createSandbox(token, request = {}, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") return createDaytonaV2Sandbox(token, request, options);
      const requestedSnapshot = String(request.snapshot || "").trim();
      const target = String(request.target || "").trim();
      if (!requestedSnapshot || !target) {
        throw new Error("Choose a Daytona Linux VM snapshot and one of the regions shown as available for that snapshot.");
      }

      const [regions, linuxVmRegions] = await Promise.all([
        listDaytonaRegions(token),
        listDaytonaLinuxVmRegions(token)
      ]);
      const snapshots = await listDaytonaSnapshots(token, regions, linuxVmRegions);
      const selected = snapshots.find(item => item.snapshot === requestedSnapshot);
      if (!selected) {
        throw new Error("The selected Daytona Linux VM snapshot is no longer active or available to this organization. Refresh the snapshot list and choose an available VM snapshot; no resource was created.");
      }
      if (!selected.regions.some(region => region.id === target)) {
        const snapshotHasRegion = selected.regionIds.includes(target);
        const hasLinuxVmQuota = linuxVmRegions.some(region => region.regionId === target);
        const reason = snapshotHasRegion && !hasLinuxVmQuota
          ? "your organization has no Linux VM sandbox-class quota in that region"
          : "the snapshot is not published in that region";
        throw new Error("Daytona cannot create " + selected.snapshot + " in region " + target + " because " + reason + ". Choose a region displayed for this snapshot; no VM was created.");
      }

      let created;
      try {
        created = await daytonaRequest("/sandbox", token, {
          method: "POST",
          timeoutMs: 70000,
          body: {
            snapshot: selected.snapshot,
            target,
            autoPauseInterval: 60
          }
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/snapshot.*not available.*region|not available in region/i.test(message)) {
          throw new Error("Daytona rejected this snapshot in region " + target + " even though its catalogue listed it there. Refresh the Daytona snapshot list and choose another available region. No VM was created.");
        }
        throw error;
      }

      const sandbox = normalizeDaytonaSandbox(created);
      if (!sandbox?.id) {
        throw new Error("Daytona accepted the VM sandbox request but did not return a sandbox ID.");
      }
      return {
        sandbox,
        accepted: true,
        snapshot: selected.snapshot,
        target,
        autoPauseInterval: 60,
        persistent: true,
        message: "Daytona created a persistent Linux VM from the selected snapshot in " + target + ". It will pause after 60 minutes of inactivity; resume preserves its filesystem and memory state."
      };
    },
    async sandboxStatus(token, sandboxId, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") return daytonaV2SandboxAction(token, "sandboxStatus", sandboxId);
      const id = validateDaytonaSandboxId(sandboxId);
      const data = await daytonaRequest("/sandbox/" + encodeURIComponent(id), token);
      return normalizeDaytonaSandbox(data);
    },
    async startSandbox(token, sandboxId, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") return daytonaV2SandboxAction(token, "startSandbox", sandboxId);
      const id = validateDaytonaSandboxId(sandboxId);
      await daytonaRequest("/sandbox/" + encodeURIComponent(id) + "/start", token, { method: "POST" });
      const data = await daytonaRequest("/sandbox/" + encodeURIComponent(id), token);
      return normalizeDaytonaSandbox(data);
    },
    async resumeSandbox(token, sandboxId, options = {}) {
      return this.startSandbox(token, sandboxId, options);
    },
    async pauseSandbox(token, sandboxId, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") return daytonaV2SandboxAction(token, "pauseSandbox", sandboxId);
      const id = validateDaytonaSandboxId(sandboxId);
      await daytonaRequest("/sandbox/" + encodeURIComponent(id) + "/pause", token, { method: "POST" });
      const data = await daytonaRequest("/sandbox/" + encodeURIComponent(id), token);
      return normalizeDaytonaSandbox(data);
    },
    async stopSandbox(token, sandboxId, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") return daytonaV2SandboxAction(token, "stopSandbox", sandboxId);
      const id = validateDaytonaSandboxId(sandboxId);
      await daytonaRequest("/sandbox/" + encodeURIComponent(id) + "/stop", token, { method: "POST" });
      const data = await daytonaRequest("/sandbox/" + encodeURIComponent(id), token);
      return normalizeDaytonaSandbox(data);
    },
    async deleteSandbox(token, sandboxId, options = {}) {
      const apiVersion = options.apiVersion || (isDaytonaV2Key(token) ? "v2" : "v0");
      if (apiVersion === "v2") return daytonaV2SandboxAction(token, "deleteSandbox", sandboxId);
      const id = validateDaytonaSandboxId(sandboxId);
      await daytonaRequest("/sandbox/" + encodeURIComponent(id), token, { method: "DELETE" });
      return { id, deleted: true };
    }
  },
  gcore: {
    name: "Gcore Cloud",
    credentialFormat: "token",
    credentialHint: "Create a Gcore API token with read access to Cloud projects, regions and instance flavours.",
    documentationUrl: "https://gcore.mintlify.dev/api-reference/cloud/projects/list-projects",
    async validate(token) {
      const data = await jsonRequest("https://api.gcore.com/cloud/v1/projects", {
        headers: { authorization: token }
      }, this.name);
      const projects = listFrom(data, ["results", "projects"]);
      if (!projects.length) throw new Error("Gcore accepted the API key but returned no accessible Cloud projects.");
      const selected = projects.find(project => project.is_default) || projects[0];
      return {
        account: selected.name || "Authorized Gcore account",
        projectId: selected.id,
        projects: projects.length
      };
    },
    async catalog(token) {
      const headers = { authorization: token };
      const [projectsData, regionsData] = await Promise.all([
        jsonRequest("https://api.gcore.com/cloud/v1/projects", { headers }, this.name),
        jsonRequest("https://api.gcore.com/cloud/v1/regions", { headers }, this.name)
      ]);
      const projects = listFrom(projectsData, ["results", "projects"]);
      if (!projects.length) throw new Error("Gcore returned no accessible Cloud projects.");
      const selected = projects.find(project => project.is_default) || projects[0];
      const regions = listFrom(regionsData, ["results", "regions"])
        .filter(item => item.has_kvm !== false && item.state !== "DELETED")
        .map(item => region(item.id, item.display_name || item.slug || item.name));
      const flavorData = await jsonRequest(
        "https://api.gcore.com/cloud/v1/projects/" + encodeURIComponent(selected.id) + "/instances/flavors",
        { headers }, this.name
      );
      const plans = listFrom(flavorData, ["results", "flavors"])
        .filter(item => item.available !== false)
        .map(item => plan(
          String(item.region_id) + ":" + item.name,
          item.name + " (" + (regions.find(r => String(r.id) === String(item.region_id))?.name || "Gcore region " + item.region_id) + ")",
          item.vcpus,
          item.ram_mib,
          null,
          null
        ));
      return { regions, plans, project: { id: selected.id, name: selected.name } };
    }
  },
  cherry: {
    name: "Cherry Servers",
    credentialFormat: "token",
    credentialHint: "Create an API token in the Cherry Servers Client Portal. Do not use your account password.",
    documentationUrl: "https://api.cherryservers.com/doc/",
    async validate(token) {
      const data = await jsonRequest("https://api.cherryservers.com/v1/teams?limit=100&offset=0", { headers: { authorization: "Bearer " + token } }, this.name);
      const teams = listFrom(data, ["teams"]);
      if (!teams.length) throw new Error("Cherry Servers returned no accessible team for this API token.");
      return { account: teams[0].name || "Cherry Servers team", teamId: teams[0].id, teams: teams.length };
    },
    async catalog(token) {
      const headers = { authorization: "Bearer " + token };
      const teamsData = await jsonRequest("https://api.cherryservers.com/v1/teams?limit=100&offset=0", { headers }, this.name);
      const teams = listFrom(teamsData, ["teams"]);
      const team = teams[0];
      if (!team?.id) throw new Error("Cherry Servers returned no accessible team for this API token.");
      const values = await Promise.all([
        jsonRequest("https://api.cherryservers.com/v1/regions?limit=100&offset=0&fields=region,href", { headers }, this.name),
        jsonRequest("https://api.cherryservers.com/v1/teams/" + encodeURIComponent(team.id) + "/plans?type=virtual&limit=100&offset=0&fields=plan,specs,pricing,region,softwares,software&currency=USD", { headers }, this.name)
      ]);
      const regions = listFrom(values[0], ["regions"]);
      const plans = listFrom(values[1], ["plans"]).filter(x => x.type === "virtual" && x.disabled !== true);
      return {
        regions: regions.map(x => region(x.slug || x.id, x.location || x.name)),
        plans: plans.filter(x => x.disabled !== true).map(x => {
          const specs = x.specs || {};
          const numeric = value => {
            const raw = value && typeof value === "object" ? value.value ?? value.amount ?? value.count : value;
            const number = Number(raw);
            return Number.isFinite(number) ? number : null;
          };
          const memoryValue = numeric(specs.memory);
          const memoryUnit = String(specs.memory?.unit || "").toLowerCase();
          const memoryMb = memoryValue === null ? null : /^(g|gb|gib)/.test(memoryUnit)
            ? memoryValue * 1024
            : /^(b|byte)/.test(memoryUnit) ? memoryValue / 1024 / 1024
            : memoryValue;
          const storageValue = numeric(specs.storage);
          const storageUnit = String(specs.storage?.unit || "").toLowerCase();
          const diskGb = storageValue === null ? null : /^(tb|tib)/.test(storageUnit)
            ? storageValue * 1024
            : /^(mb|mib)/.test(storageUnit) ? storageValue / 1024
            : storageValue;
          const monthly = (x.pricing || []).find(item => /month/i.test(item.unit || "")) || x.pricing?.[0];
          return plan(
            x.slug || x.id,
            x.title || x.name,
            numeric(specs.vcpus) ?? numeric(specs.cpus),
            memoryMb,
            diskGb,
            monthly?.price ?? x.price ?? null
          );
        })
      };
    }
  },
  leaseweb: {
    name: "Leaseweb Public Cloud",
    credentialFormat: "token",
    credentialHint: "Generate a Public Cloud API key in the Leaseweb Customer Portal. Evechain reads Public Cloud regions and instance types.",
    documentationUrl: "https://developer.leaseweb.com/docs/",
    async validate(token) {
      const data = await jsonRequest("https://api.leaseweb.com/publicCloud/v1/regions?limit=100&offset=0", { headers: { "X-LSW-Auth": token } }, this.name);
      return { account: "Leaseweb API key accepted", regionsAvailable: listFrom(data, ["regions"]).length };
    },
    async catalog(token) {
      const headers = { "X-LSW-Auth": token };
      const data = await jsonRequest("https://api.leaseweb.com/publicCloud/v1/regions?limit=100&offset=0", { headers }, this.name);
      const regions = listFrom(data, ["regions"]);
      const all = await Promise.all(regions.map(async r => {
        const d = await jsonRequest("https://api.leaseweb.com/publicCloud/v1/instanceTypes?region=" + encodeURIComponent(r.name) + "&limit=100&offset=0", { headers }, this.name);
        return listFrom(d, ["instanceTypes"]).map(x => ({ ...x, _region: r.name }));
      }));
      return {
        regions: regions.map(x => region(x.name, x.location || x.name)),
        plans: all.flat().map(x => plan(
          x.name + "@" + x._region,
          x.name + " (" + x._region + ")",
          x.resources?.cpu?.value,
          Number(x.resources?.memory?.value) * (/gib/i.test(x.resources?.memory?.unit || "") ? 1024 : 1),
          x.minDiskSize ?? null,
          x.prices?.monthly ?? null
        ))
      };
    }
  },
  hostinger: {
    name: "Hostinger VPS",
    inventoryOnly: true,
    credentialFormat: "token",
    credentialHint: "Create an API token in Hostinger hPanel → API and grant VPS read permissions.",
    documentationUrl: "https://docs.hostinger.com/api-reference/overview",
    async validate(token) {
      const data = await jsonRequest("https://developers.hostinger.com/api/vps/v1/virtual-machines?page=1&per_page=100", { headers: { authorization: "Bearer " + token } }, this.name);
      const machines = listFrom(data, ["data", "virtualMachines", "virtual_machines"]);
      return { account: "Hostinger API token accepted", existingVps: machines.length };
    },
    async catalog(token) {
      const data = await jsonRequest("https://developers.hostinger.com/api/vps/v1/virtual-machines?page=1&per_page=100", { headers: { authorization: "Bearer " + token } }, this.name);
      const machines = listFrom(data, ["data", "virtualMachines", "virtual_machines"]);
      return {
        regions: [...new Set(machines.map(x => x.region || x.location).filter(Boolean))].map(x => region(x, x)),
        plans: machines.map(x => plan(x.id || x.virtualMachineId, x.name || x.hostname || "Hostinger VPS",
          x.specifications?.cpu || x.vcpu || x.cores,
          x.specifications?.ram || x.ram_mb || x.memoryMb,
          x.specifications?.disk || x.disk_gb, null)),
        inventoryOnly: true
      };
    }
  },
  kamatera: {
    name: "Kamatera",
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"clientId":"YOUR_API_CLIENT_ID","secret":"YOUR_API_SECRET"}. Create both in the Kamatera API key page.',
    documentationUrl: "https://www.kamatera.com/knowledgebase/api-documentation/",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["clientId", "secret"]); },
    async authenticate(credentials) {
      const data = await jsonRequest("https://console.kamatera.com/service/authenticate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientId: credentials.clientId, secret: credentials.secret })
      }, this.name);
      if (!data.authentication) throw new Error("Kamatera did not return an API session token.");
      return data.authentication;
    },
    async validate(credentials) {
      const session = await this.authenticate(credentials);
      const data = await jsonRequest("https://console.kamatera.com/service/servers", {
        headers: { authorization: "Bearer " + session, "content-type": "application/json" }
      }, this.name);
      return { account: "Kamatera API authenticated", existingServers: Array.isArray(data) ? data.length : 0 };
    },
    async catalog(credentials) {
      const session = await this.authenticate(credentials);
      const data = await jsonRequest("https://console.kamatera.com/service/server", {
        headers: { authorization: "Bearer " + session, "content-type": "application/json" }
      }, this.name);
      const regions = Object.entries(data.datacenter || {}).map(([id, name]) => region(id, name));
      const cpus = Array.isArray(data.cpu) ? data.cpu : [];
      const ram = Object.values(data.ram || {}).flat().map(Number).filter(Number.isFinite);
      const plans = cpus.flatMap(c => ram.slice(0, 8).map(m => plan(c + "-" + m, c + " CPU / " + m + " MB", Number(String(c).match(/\d+/)?.[0]), m, null, null)));
      return { regions, plans };
    }
  },
  contabo: {
    name: "Contabo",
    inventoryOnly: true,
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"clientId":"...","clientSecret":"...","apiUser":"your-email","apiPassword":"..."}. Create API credentials in Contabo Customer Control Panel → Security & Access.',
    documentationUrl: "https://api.contabo.com/",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["clientId", "clientSecret", "apiUser", "apiPassword"]); },
    async authenticate(c) {
      const form = new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, username: c.apiUser, password: c.apiPassword, grant_type: "password" });
      const response = await fetch("https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token", {
        method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: form.toString(), signal: AbortSignal.timeout(20000)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.access_token) throw new Error("Contabo could not authenticate these API credentials.");
      return data.access_token;
    },
    async validate(c) {
      const token = await this.authenticate(c);
      const data = await jsonRequest("https://api.contabo.com/v1/compute/instances?page=1&size=100", {
        headers: { authorization: "Bearer " + token, "x-request-id": crypto.randomUUID() }
      }, this.name);
      return { account: "Contabo API authenticated", existingVps: listFrom(data, ["data", "instances"]).length };
    },
    async catalog(c) {
      const token = await this.authenticate(c);
      const data = await jsonRequest("https://api.contabo.com/v1/compute/instances?page=1&size=100", {
        headers: { authorization: "Bearer " + token, "x-request-id": crypto.randomUUID() }
      }, this.name);
      const items = listFrom(data, ["data", "instances"]);
      return {
        regions: [...new Set(items.map(x => x.region || x.dataCenter).filter(Boolean))].map(x => region(x, x)),
        plans: items.map(x => plan(
          x.instanceId || x.productId,
          x.displayName || x.name || x.productName || x.productId || "Contabo VPS",
          x.cpuCores,
          x.ramMb,
          Number(x.diskMb) > 0 ? Number(x.diskMb) / 1024 : x.diskSizeGb ?? null,
          null
        )),
        inventoryOnly: true
      };
    }
  },
  exoscale: {
    name: "Exoscale",
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"key":"EXOSCALE_API_KEY","secret":"EXOSCALE_API_SECRET","zone":"ch-gva-2"}. Create a key with read-only Compute access.',
    documentationUrl: "https://community.exoscale.com/reference/api/",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["key", "secret", "zone"]); },
    async signedRequest(c, path) {
      const base = "https://api-" + c.zone + ".exoscale.com";
      const expires = Math.floor(Date.now() / 1000) + 60;
      const pathname = "/v2/" + path.replace(/^\//, "");
      // Exoscale signs five newline-separated request parts: method/path,
      // body, query values, signed headers, and expiry. Empty parts stay blank.
      const message = "GET " + pathname + "\n\n\n\n" + expires;
      const signature = base64(await hmac(bytes(c.secret), message));
      return jsonRequest(base + pathname, {
        headers: { authorization: "EXO2-HMAC-SHA256 credential=" + c.key + ",expires=" + expires + ",signature=" + signature }
      }, this.name);
    },
    async validate(c) {
      const data = await this.signedRequest(c, "instance");
      return { account: "Exoscale " + c.zone, existingInstances: listFrom(data, ["instances"]).length };
    },
    async catalog(c) {
      const values = await Promise.all([this.signedRequest(c, "zone"), this.signedRequest(c, "instance-type")]);
      return {
        regions: listFrom(values[0], ["zones"]).map(x => region(x.name || x.id, x.description || x.name)),
        plans: listFrom(values[1], ["instance-types", "instanceTypes"]).map(x => plan(
          x.id || x.name,
          [x.family, x.size].filter(Boolean).join(" ") || x.name || x.id,
          x.cpus || x.cores || x.vcpus,
          Number(x.memory || x.memory_mb) ? Number(x.memory || x.memory_mb) * (x.memory_mb ? 1 : 1024) : null,
          x.disk_size || x.disk_gb,
          null
        ))
      };
    }
  },
  atlantic: {
    name: "Atlantic.Net",
    inventoryOnly: true,
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"accessKey":"ATLANTIC_API_KEY","privateKey":"ATLANTIC_API_SECRET"}. Find both in Cloud Portal → API Info.',
    documentationUrl: "https://www.atlantic.net/docs/api/",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["accessKey", "privateKey"]); },
    async query(c, action) {
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const guid = crypto.randomUUID();
      const signature = base64(await hmac(bytes(c.privateKey), timestamp + guid));
      const params = new URLSearchParams({
        Action: action,
        Format: "json",
        Version: "2010-12-30",
        ACSAccessKeyId: c.accessKey,
        Timestamp: timestamp,
        Rndguid: guid,
        Signature: signature
      });
      return jsonRequest("https://cloudapi.atlantic.net/?" + params.toString(), {}, this.name);
    },
    instanceItems(data) {
      const response = data["list-instancesresponse"] || data["list-instances-response"] || {};
      const set = response.instancesSet || response.InstancesSet || {};
      if (Array.isArray(set)) return set;
      return Object.values(set).filter(value => value && typeof value === "object");
    },
    locationItems(data) {
      const response = data["list-locationsresponse"] || data["list-locations-response"] || {};
      const set = response.KeysSet || response.keysSet || {};
      if (Array.isArray(set)) return set;
      return Object.values(set).filter(value => value && typeof value === "object");
    },
    async validate(c) {
      const data = await this.query(c, "list-instances");
      const instances = this.instanceItems(data);
      return { account: "Atlantic.Net API key accepted", existingServers: instances.length };
    },
    async catalog(c) {
      const [instanceData, locationData] = await Promise.all([
        this.query(c, "list-instances"),
        this.query(c, "list-locations")
      ]);
      const items = this.instanceItems(instanceData);
      const locations = this.locationItems(locationData);
      return {
        regions: locations.map(item => region(
          item.location_code || item.location_name,
          item.description || item.location_name || item.location_code
        )),
        plans: items.map(item => plan(
          item.InstanceId || item.instanceid,
          item.vm_name || item.InstanceName || item.InstanceId || "Atlantic.Net server",
          item.vm_cpu_req || item.CPU || item.cpu,
          item.vm_ram_req || item.Memory || item.memory_mb,
          item.vm_disk_req || item.Disk || item.disk_gb,
          null
        )).map((entry, index) => ({ ...entry, priceHourly: items[index]?.rate_per_hr ?? null })),
        inventoryOnly: true
      };
    }
  },
  ovhcloud: {
    name: "OVHcloud VPS",
    inventoryOnly: true,
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"applicationKey":"...","applicationSecret":"...","consumerKey":"...","endpoint":"ovh-eu"}. Generate API credentials in the OVHcloud API console.',
    documentationUrl: "https://docs.ovhcloud.com/en/guides/manage-and-operate/api/first-steps",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["applicationKey", "applicationSecret", "consumerKey"]); },
    async signedRequest(c, path) {
      const base = c.endpoint === "ovh-us" ? "https://api.us.ovhcloud.com" : c.endpoint === "ovh-ca" ? "https://ca.api.ovh.com" : "https://eu.api.ovh.com";
      const timeResponse = await fetch(base + "/1.0/auth/time", { signal: AbortSignal.timeout(15000) });
      if (!timeResponse.ok) throw new Error("OVHcloud time service is unavailable.");
      const timestamp = (await timeResponse.text()).trim();
      const url = base + path;
      const signature = "$1$" + hex(await digest(c.applicationSecret + "+" + c.consumerKey + "+GET+" + url + "++" + timestamp, "SHA-1"));
      return jsonRequest(url, { headers: {
        "X-Ovh-Application": c.applicationKey, "X-Ovh-Consumer": c.consumerKey,
        "X-Ovh-Timestamp": timestamp, "X-Ovh-Signature": signature
      } }, this.name);
    },
    async validate(c) {
      const services = await this.signedRequest(c, "/1.0/vps");
      return { account: "OVHcloud API credentials accepted", existingVps: Array.isArray(services) ? services.length : 0 };
    },
    async catalog(c) {
      const services = await this.signedRequest(c, "/1.0/vps");
      const details = await Promise.all((Array.isArray(services) ? services : []).slice(0, 20).map(async id => {
        const detail = await this.signedRequest(c, "/1.0/vps/" + encodeURIComponent(id));
        return { ...detail, serviceName: id };
      }));
      return {
        regions: [...new Set(details.map(x => x.region || x.datacenter).filter(Boolean))].map(x => region(x, x)),
        plans: details.map(x => plan(x.model || x.offer || x.serviceName, x.model || x.name || x.serviceName, x.vcore || x.cores, x.memory || x.ram, x.disk || x.diskSize, null)),
        inventoryOnly: true
      };
    }
  },
  ionos: {
    name: "IONOS Cloud",
    inventoryOnly: true,
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"username":"IONOS_API_USER","password":"IONOS_API_PASSWORD"}. Use an account with read-only Cloud API permissions.',
    documentationUrl: "https://docs.ionos.com/reference",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["username", "password"]); },
    auth(c) { return { authorization: "Basic " + btoa(c.username + ":" + c.password) }; },
    async validate(c) {
      const data = await jsonRequest("https://api.ionos.com/cloudapi/v6/datacenters?depth=1", { headers: this.auth(c) }, this.name);
      return { account: "IONOS Cloud API accepted", datacenters: data.items?.length || 0 };
    },
    async catalog(c) {
      const data = await jsonRequest("https://api.ionos.com/cloudapi/v6/datacenters?depth=2", { headers: this.auth(c) }, this.name);
      const datacenters = data.items || [];
      const servers = datacenters.flatMap(dc => (dc.entities?.servers?.items || []).map(server => ({ ...server, location: dc.properties?.location })));
      return {
        regions: [...new Set(datacenters.map(x => x.properties?.location).filter(Boolean))].map(x => region(x, x)),
        plans: servers.map(x => plan(x.id, x.properties?.name || x.properties?.type || x.id, x.properties?.cores, x.properties?.ram, x.properties?.bootVolume?.size, null)),
        inventoryOnly: true
      };
    }
  },
  aws: {
    name: "Amazon Web Services EC2",
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"accessKeyId":"AWS_ACCESS_KEY_ID","secretAccessKey":"AWS_SECRET_ACCESS_KEY","region":"us-east-1"}. Use IAM credentials limited to STS GetCallerIdentity and EC2 DescribeRegions/DescribeInstanceTypes.',
    documentationUrl: "https://docs.aws.amazon.com/ec2/",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["accessKeyId", "secretAccessKey"]); },
    async validate(c) {
      const xml = await awsRequest(c, "sts", "GetCallerIdentity");
      const account = xmlTags(xml, "Account")[0];
      const arn = xmlTags(xml, "Arn")[0];
      if (!account) throw new Error("AWS did not return an account identity.");
      return { account, arn: arn || null, region: c.region || "us-east-1" };
    },
    async catalog(c) {
      const regionsXml = await awsRequest(c, "ec2", "DescribeRegions", { AllRegions: "false" });
      const instanceTypes = [];
      let nextToken = null;
      let page = 0;
      do {
        const params = { MaxResults: "100", ...(nextToken ? { NextToken: nextToken } : {}) };
        const xml = await awsRequest(c, "ec2", "DescribeInstanceTypes", params);
        instanceTypes.push(...xmlTopLevelItemBlocks(xml, "instanceTypeSet"));
        nextToken = xmlTags(xml, "nextToken")[0] || null;
        page += 1;
      } while (nextToken && page < 10);
      return {
        regions: xmlTags(regionsXml, "regionName").map(x => region(x, x)),
        plans: instanceTypes.map((block, i) => plan(
          xmlTags(block, "instanceType")[0] || "ec2-type-" + i,
          xmlTags(block, "instanceType")[0] || "EC2 instance type",
          xmlTags(block, "defaultVCpus")[0],
          xmlTags(block, "sizeInMiB")[0],
          null,
          null
        )).filter(x => x.vcpus || x.memoryMb)
      };
    }
  },
  "google-cloud": {
    name: "Google Cloud Compute Engine",
    credentialFormat: "json",
    credentialHint: "Paste the full Google Cloud service-account JSON key. Grant Compute Viewer on the project; create a service-account key in Google Cloud IAM.",
    documentationUrl: "https://docs.cloud.google.com/compute/docs/reference/rest/v1",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["project_id", "client_email", "private_key"]); },
    async validate(c) {
      const token = await googleAccessToken(c);
      const data = await jsonRequest("https://compute.googleapis.com/compute/v1/projects/" + encodeURIComponent(c.project_id) + "/zones?maxResults=100", { headers: { authorization: "Bearer " + token } }, this.name);
      return { account: c.project_id, project: c.project_id, zonesAvailable: data.items?.length || 0 };
    },
    async catalog(c) {
      const token = await googleAccessToken(c);
      const headers = { authorization: "Bearer " + token };
      const values = await Promise.all([
        jsonRequest("https://compute.googleapis.com/compute/v1/projects/" + encodeURIComponent(c.project_id) + "/zones?maxResults=100", { headers }, this.name),
        jsonRequest("https://compute.googleapis.com/compute/v1/projects/" + encodeURIComponent(c.project_id) + "/aggregated/machineTypes?maxResults=500", { headers }, this.name)
      ]);
      const plans = Object.values(values[1].items || {}).flatMap(x => x.machineTypes || []).map(x => plan(x.name, x.name, x.guestCpus, x.memoryMb, null, null));
      return { regions: (values[0].items || []).map(x => region(x.name, x.description || x.name)), plans };
    }
  },
  oracle: {
    name: "Oracle Cloud Infrastructure",
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"tenancy":"ocid1.tenancy...","user":"ocid1.user...","fingerprint":"aa:bb:...","privateKey":"-----BEGIN PRIVATE KEY-----...","region":"us-ashburn-1","compartmentId":"ocid1.compartment..."}. Use a read-only API signing key.',
    documentationUrl: "https://docs.oracle.com/en-us/iaas/Content/API/Concepts/usingapi.htm",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["tenancy", "user", "fingerprint", "privateKey", "region", "compartmentId"]); },
    async validate(c) {
      const data = await ociRequest(c, "/availabilityDomains?compartmentId=" + encodeURIComponent(c.compartmentId));
      return { account: c.tenancy, availabilityDomains: Array.isArray(data) ? data.length : 0, region: c.region };
    },
    async catalog(c) {
      const domains = await ociRequest(c, "/availabilityDomains?compartmentId=" + encodeURIComponent(c.compartmentId));
      const all = await Promise.all((Array.isArray(domains) ? domains : []).map(async d => {
        const data = await ociRequest(c, "/shapes?compartmentId=" + encodeURIComponent(c.compartmentId) + "&availabilityDomain=" + encodeURIComponent(d.name));
        return { domain: d, shapes: data.items || [] };
      }));
      return {
        regions: all.map(x => region(x.domain.name, x.domain.name)),
        plans: all.flatMap(x => x.shapes).map(x => plan(x.shape, x.shape, x.ocpus, Number(x.memoryInGB) * 1024, null, null))
      };
    }
  },
  azure: {
    name: "Microsoft Azure Virtual Machines",
    credentialFormat: "json",
    credentialHint: 'Paste JSON: {"tenantId":"...","clientId":"...","clientSecret":"...","subscriptionId":"..."}. Give the service principal Reader and Compute resource read permissions.',
    documentationUrl: "https://learn.microsoft.com/en-us/rest/api/compute/resourceskus/list",
    parseCredentials(raw) { return parseJsonCredentials(raw, this.name, ["tenantId", "clientId", "clientSecret", "subscriptionId"]); },
    async validate(c) {
      const token = await azureAccessToken(c);
      const data = await jsonRequest("https://management.azure.com/subscriptions/" + encodeURIComponent(c.subscriptionId) + "/locations?api-version=2022-12-01", {
        headers: { authorization: "Bearer " + token }
      }, this.name);
      return { account: c.subscriptionId, subscription: c.subscriptionId, regionsAvailable: data.value?.length || 0 };
    },
    async catalog(c) {
      const token = await azureAccessToken(c);
      const headers = { authorization: "Bearer " + token };
      const locationsData = await jsonRequest("https://management.azure.com/subscriptions/" + encodeURIComponent(c.subscriptionId) + "/locations?api-version=2022-12-01", {
        headers
      }, this.name);
      const locations = (locationsData.value || []).filter(location =>
        location.name && location.metadata?.regionType !== "Logical"
      ).slice(0, 20);
      const skuResults = await Promise.all(locations.map(async location => {
        const filter = "location eq '" + location.name + "'";
        const url = "https://management.azure.com/subscriptions/" + encodeURIComponent(c.subscriptionId) +
          "/providers/Microsoft.Compute/skus?api-version=2021-07-01&$filter=" + encodeURIComponent(filter);
        const data = await jsonRequest(url, { headers }, this.name);
        return { location, skus: data.value || [] };
      }));
      const plans = skuResults.flatMap(({ location, skus }) => skus
        .filter(sku =>
          sku.resourceType === "virtualMachines" &&
          (sku.locations || []).some(name => String(name).toLowerCase() === location.name.toLowerCase()) &&
          !(sku.restrictions || []).length
        )
        .map(sku => {
          const capabilities = Object.fromEntries((sku.capabilities || []).map(item => [item.name, item.value]));
          const memoryGb = Number(capabilities.MemoryGB);
          return plan(
            sku.name + "@" + location.name,
            sku.name + " (" + (location.displayName || location.name) + ")",
            capabilities.vCPUs,
            Number.isFinite(memoryGb) && memoryGb > 0 ? memoryGb * 1024 : null,
            null,
            null
          );
        })
      );
      return {
        regions: locations.map(location => region(location.name, location.displayName || location.name)),
        plans
      };
    }
  },

  "github-codespaces": {
    name: "GitHub Codespaces",
    credentialFormat: "token",
    credentialHint: "Recommended: choose Connect with GitHub to authorize Codespaces access. Manual fallback: use a fine-grained GitHub personal access token with Codespaces repository read/write and Codespaces lifecycle admin write permissions. GitHub bills Codespaces usage to your own account.",
    documentationUrl: "https://docs.github.com/en/rest/codespaces/codespaces",
    catalogMode: "sandboxes",
    parseCredentials(raw) {
      const token = String(raw || "").trim();
      if (token.length < 20 || token.length > 8192 || /\s/.test(token)) {
        throw new Error("Enter a complete GitHub OAuth token or fine-grained personal access token without whitespace.");
      }
      return token;
    },
    async validate(token, options = {}) {
      // Saved OAuth connections already carry the GitHub login verified during
      // the OAuth callback. Reuse that label and avoid an unnecessary profile
      // request; the Codespaces inventory request still validates live access.
      const knownLogin = String(options.accountLabel || "").trim();
      if (knownLogin) {
        return { username: knownLogin, account: knownLogin, authenticated: true, identitySource: "saved-oauth-connection" };
      }
      return validateGitHubCodespacesToken(token);
    },
    async catalog(token) {
      let sandboxes = [];
      let catalogWarning = null;
      try {
        sandboxes = await listGitHubCodespaces(token);
      } catch (error) {
        // OAuth authorization can be valid while GitHub's Codespaces inventory
        // endpoint is temporarily returning a gateway/internal error. Keep the
        // account connected and let the user retry inventory without reconnecting.
        const status = Number(error?.status || 0);
        if (status !== 429 && status < 500) throw error;
        catalogWarning = error instanceof Error
          ? error.message
          : "GitHub's Codespaces inventory is temporarily unavailable. Retry the inventory refresh shortly.";
      }
      return {
        resourceType: "codespaces",
        sandboxes,
        catalogWarning,
        snapshots: [],
        images: [],
        regions: [],
        plans: [],
        createAllowed: true,
        canCreateSandbox: true,
        canDeleteSandbox: true,
        maxLifetimeHours: 12,
        defaultIdleTimeoutMinutes: 30,
        runtimeWarning: "GitHub Codespaces is temporary development compute, not a persistent VPS. GitHub enforces a maximum 12-hour lifetime for each active Codespace and stops idle Codespaces. Public port forwarding is not a guarantee of inbound P2P reachability."
      };
    },
    async createSandbox(token, request = {}) {
      return createGitHubCodespace(token, request);
    },
    async sandboxStatus(token, resourceId) {
      return getGitHubCodespace(token, resourceId);
    },
    async startSandbox(token, resourceId) {
      return actOnGitHubCodespace(token, "startSandbox", resourceId);
    },
    async resumeSandbox(token, resourceId) {
      return actOnGitHubCodespace(token, "resumeSandbox", resourceId);
    },
    async pauseSandbox(token, resourceId) {
      return actOnGitHubCodespace(token, "pauseSandbox", resourceId);
    },
    async stopSandbox(token, resourceId) {
      return actOnGitHubCodespace(token, "stopSandbox", resourceId);
    },
    async deleteSandbox(token, resourceId) {
      return actOnGitHubCodespace(token, "deleteSandbox", resourceId);
    }
  },

  kaggle: {
    name: "Kaggle Compute",
    credentialFormat: "json",
    credentialHint: "Connect with either legacy kaggle.json credentials { \"username\": \"your-kaggle-username\", \"key\": \"your-kaggle-api-key\" } or a current API access token { \"username\": \"your-kaggle-username\", \"token\": \"your-kaggle-access-token\" }. Kaggle credentials stay request-only except for page-memory session controls.",
    documentationUrl: "https://github.com/Kaggle/kaggle-cli/blob/main/docs/kernels.md",
    catalogMode: "notebooks",
    parseCredentials(raw) {
      const credentials = parseJsonCredentials(raw, this.name, ["username"]);
      const key = typeof credentials.key === "string" ? credentials.key.trim() : "";
      const token = typeof credentials.token === "string" ? credentials.token.trim() : "";
      if (!key && !token) throw new Error('Kaggle credentials need either a "key" from kaggle.json or a "token" access token.');
      return { username: credentials.username.trim(), key, token };
    },
    async validate(credentials) {
      const username = await verifyKaggleIdentity(credentials);
      return { account: username, username, authenticated: true };
    },
    async catalog(credentials) {
      const data = await kaggleRequest("kernels.KernelsApiService/ListKernels", {
        user: credentials.username,
        group: "PROFILE",
        pageSize: 100
      }, credentials);
      const notebooks = listFrom(data, ["kernels"]).map(item => {
        const ref = String(item.ref || (item.author || credentials.username) + "/" + item.slug);
        const [owner, slug] = ref.split("/");
        return {
          id: ref,
          ref,
          name: item.title || item.slug || ref,
          owner: owner || item.author || credentials.username,
          language: item.language || "Unknown",
          version: item.currentVersionNumber ?? null,
          lastRun: item.lastRunTime || null,
          isPrivate: item.isPrivate ?? null,
          url: "https://www.kaggle.com/code/" + encodeURIComponent(owner || credentials.username) + "/" + encodeURIComponent(slug || item.slug || "")
        };
      }).filter(item =>
        item.ref.includes("/") &&
        item.owner.toLowerCase() === credentials.username.toLowerCase() &&
        item.url.endsWith("/" + encodeURIComponent(item.ref.split("/")[1]))
      ).slice(0, 50);
      return { resourceType: "notebooks", notebooks, regions: [], plans: [] };
    },
    async listActiveSessions(credentials) {
      const username = await verifyKaggleIdentity(credentials);
      return listKaggleActiveSessions(credentials, username);
    },
    async startSession(credentials, notebookRef) {
      const username = await verifyKaggleIdentity(credentials);
      const target = parseKaggleNotebookRef(notebookRef, username);
      const kernel = await kaggleRequest("kernels.KernelsApiService/GetKernel", {
        userName: target.owner,
        kernelSlug: target.slug
      }, credentials);
      const metadata = kernel.metadata || {};
      const machineShape = ["NvidiaTeslaT4", "Tpu1VmV38"].includes(String(metadata.machineShape || ""))
        ? String(metadata.machineShape)
        : "";
      const operation = await kaggleRequest("kernels.KernelsApiService/CreateKernelSession", {
        slug: target.ref,
        language: String(metadata.language || "python").toLowerCase(),
        kernelType: String(metadata.kernelType || "notebook").toLowerCase(),
        dockerImage: metadata.dockerImage || "",
        machineShape,
        enableInternet: metadata.enableInternet !== false
      }, credentials);
      return {
        notebook: target.ref,
        status: "START_REQUESTED",
        operation: operation.name || operation.operation?.name || null,
        notebookUrl: "https://www.kaggle.com/code/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.slug) + "/edit"
      };
    },
    async createNodeRunner(credentials, request = {}) {
      const username = await verifyKaggleIdentity(credentials);
      // SaveKernel is authoritative for batch capacity. Avoid pre-scanning
      // dozens of notebook sessions on every successful launch.
      const slug = String(request.slug || "").trim();
      const title = String(request.title || "").trim();
      const notebookSource = String(request.source || "");
      const parts = slug.split("/");
      if (parts.length !== 2 || parts[0].toLowerCase() !== username.toLowerCase() ||
          !/^evechain-node-[a-f0-9-]{8,64}$/i.test(parts[1]) ||
          !title || title.length > 80 || !notebookSource || notebookSource.length > 160000) {
        throw new Error("The private Evechain Kaggle node runner metadata is invalid.");
      }
      const machineShape = String(request.machineShape || "").trim();
      if (machineShape && !/^[A-Za-z0-9_-]{2,80}$/.test(machineShape)) {
        throw new Error("The selected Kaggle machine shape is invalid.");
      }
      const payload = {
        slug,
        newTitle: title,
        text: notebookSource,
        language: "python",
        kernelType: "script",
        isPrivate: true,
        enableInternet: true,
        ...(machineShape ? { machineShape } : {})
      };
      let result;
      try {
        result = await kaggleRequest("kernels.KernelsApiService/SaveKernel", payload, credentials);
      } catch (error) {
        if (/maximum batch cpu session count|batch cpu session count.*reached/i.test(String(error?.message || ""))) {
          let refreshed;
          try {
            refreshed = await listKaggleActiveSessions(credentials, username);
          } catch (scanError) {
            refreshed = {
              complete: false,
              checked: 0,
              groupsChecked: [],
              activeSessions: [],
              statusFailures: [],
              listingFailures: [{
                group: "Kaggle session discovery",
                message: String(scanError?.message || "The follow-up notebook scan failed.")
                  .replace(/[\r\n\0]+/g, " ").slice(0, 180)
              }]
            };
          }
          throw kaggleBatchSlotError(refreshed.activeSessions, error?.message, refreshed);
        }
        throw error;
      }
      if (result.error) {
        if (/maximum batch cpu session count|batch cpu session count.*reached/i.test(String(result.error))) {
          let refreshed;
          try {
            refreshed = await listKaggleActiveSessions(credentials, username);
          } catch (scanError) {
            refreshed = {
              complete: false,
              checked: 0,
              groupsChecked: [],
              activeSessions: [],
              statusFailures: [],
              listingFailures: [{
                group: "Kaggle session discovery",
                message: String(scanError?.message || "The follow-up notebook scan failed.")
                  .replace(/[\r\n\0]+/g, " ").slice(0, 180)
              }]
            };
          }
          throw kaggleBatchSlotError(refreshed.activeSessions, String(result.error), refreshed);
        }
        throw new Error("Kaggle could not save and run the private Evechain script: " + String(result.error).slice(0, 240));
      }
      return {
        notebook: slug,
        versionNumber: result.versionNumber ?? result.version_number ?? null,
        operation: result.operation?.name || result.name || null,
        notebookUrl: result.url || ("https://www.kaggle.com/code/" + encodeURIComponent(username) + "/" + encodeURIComponent(parts[1]))
      };
    },
    async sessionStatus(credentials, notebookRef) {
      const username = await verifyKaggleIdentity(credentials);
      const target = parseKaggleNotebookRef(notebookRef, username);
      const result = await kaggleRequest("kernels.KernelsApiService/GetKernelSessionStatus", {
        userName: target.owner,
        kernelSlug: target.slug
      }, credentials);
      const status = normalizeKaggleSessionStatus(result.status);
      let log = "";
      if (["COMPLETE", "ERROR", "CANCEL_REQUESTED", "CANCEL_ACKNOWLEDGED"].includes(status)) {
        try {
          const output = await kaggleRequest("kernels.KernelsApiService/ListKernelSessionOutput", {
            userName: target.owner,
            kernelSlug: target.slug,
            pageSize: 50
          }, credentials);
          log = String(output.log || "").slice(-4000);
        } catch {}
      }
      return {
        notebook: target.ref,
        status,
        failureMessage: result.failureMessage || null,
        log: log || null,
        notebookUrl: "https://www.kaggle.com/code/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.slug) + "/edit"
      };
    }
  },
};

// Daytona v2 toolbox helpers used by the temporary node runner. The toolbox URL
// is obtained from the authenticated sandbox record and restricted to Daytona's
// own HTTPS domain before any provider credential is sent to it.
function daytonaToolboxBase(value) {
  let parsed;
  try { parsed = new URL(String(value || "")); } catch {
    throw new Error("Daytona did not return a valid toolbox proxy URL for this sandbox.");
  }
  const host = parsed.hostname.toLowerCase();
  const trustedDomain = host.endsWith(".daytona.app") || host.endsWith(".daytona.io");
  const pathname = parsed.pathname.endsWith("/") ? parsed.pathname.slice(0, -1) : parsed.pathname;
  if (parsed.protocol !== "https:" || !trustedDomain ||
      parsed.username || parsed.password || parsed.search || parsed.hash ||
      !pathname.endsWith("/toolbox")) {
    throw new Error("Daytona returned an unsafe toolbox proxy URL. Evechain stopped before sending provider credentials.");
  }
  const normalized = parsed.toString();
  return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
}

async function daytonaToolboxRequest(toolboxBase, sandboxId, path, token, options = {}) {
  const url = daytonaToolboxBase(toolboxBase) + "/" + encodeURIComponent(sandboxId) + path;
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {})
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(options.timeoutMs || 60000)
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; }
  catch {
    throw Object.assign(new Error("Daytona toolbox returned an unexpected response format."), { status: 502 });
  }
  if (!response.ok) {
    const detail = String(data.message || data.error?.message || data.error || data.detail || "Daytona toolbox request failed.").slice(0, 240);
    throw Object.assign(new Error("Daytona toolbox request failed (" + response.status + "). " + detail), { status: response.status });
  }
  return data;
}

async function daytonaPreviewLinkRequest(token, sandboxId, port) {
  const id = validateDaytonaSandboxId(sandboxId);
  const number = Number(port);
  const data = await daytonaV2Request(
    "/sandboxes/" + encodeURIComponent(id) + "/ports/" + number + "/preview-url",
    token,
    { method: "POST", timeoutMs: 30000 }
  );
  const endpoint = data.endpoint || data.port || data.preview || data.data || data;
  const candidates = [
    endpoint.url,
    endpoint.preview_url,
    endpoint.previewUrl,
    endpoint.preview?.url,
    endpoint.preview_link?.url,
    data.url,
    data.preview_url,
    data.previewUrl
  ];
  const url = String(candidates.find(value => typeof value === "string" && value.trim()) || "").trim();
  if (!url) {
    throw Object.assign(
      new Error("Daytona created the port preview but did not return a URL. Check that the sandbox is running and retry."),
      { status: 502 }
    );
  }
  let parsed;
  try { parsed = new URL(url); }
  catch { throw Object.assign(new Error("Daytona returned an invalid preview URL."), { status: 502 }); }
  const hostname = parsed.hostname.toLowerCase();
  const trustedPreviewHost =
    hostname.endsWith(".proxy.daytona.work") ||
    hostname.endsWith(".daytona.app") ||
    hostname.endsWith(".daytona.io");
  if (parsed.protocol !== "https:" || !trustedPreviewHost ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw Object.assign(new Error("Daytona returned a preview URL outside its trusted HTTPS preview domains."), { status: 502 });
  }
  return {
    url: parsed.origin,
    port: number,
    public: endpoint.public !== false && data.public !== false,
    token: typeof (endpoint.token || data.token) === "string" ? (endpoint.token || data.token) : null
  };
}

export async function exposeDaytonaSandboxPort(token, sandboxId, port) {
  const id = validateDaytonaSandboxId(sandboxId);
  const number = Number(port);
  if (!Number.isInteger(number) || number < 1 || number > 65535 || [2280, 2281, 22220].includes(number)) {
    throw new Error("The requested Daytona preview port is invalid.");
  }
  const exposed = await daytonaV2Request(
    "/sandboxes/" + encodeURIComponent(id) + "/ports/" + number,
    token,
    {
      method: "PUT",
      body: { public: true },
      timeoutMs: 30000
    }
  );
  const endpoint = exposed.endpoint || exposed.port || exposed.data || exposed;
  const exposedUrl = String(
    endpoint.url || endpoint.preview_url || endpoint.previewUrl || ""
  ).trim();

  // The v2 PUT normally returns the endpoint URL. Some provider responses only
  // confirm exposure, so use the v2 POST preview-url operation as a fallback.
  const preview = exposedUrl
    ? { url: exposedUrl, port: number, public: endpoint.public !== false, token: null }
    : await daytonaPreviewLinkRequest(token, id, number);

  let parsed;
  try { parsed = new URL(preview.url); }
  catch { throw Object.assign(new Error("Daytona returned an invalid preview URL."), { status: 502 }); }
  const hostname = parsed.hostname.toLowerCase();
  const trustedPreviewHost =
    hostname.endsWith(".proxy.daytona.work") ||
    hostname.endsWith(".daytona.app") ||
    hostname.endsWith(".daytona.io");
  if (parsed.protocol !== "https:" || !trustedPreviewHost ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw Object.assign(new Error("Daytona returned a preview URL outside its trusted HTTPS preview domains."), { status: 502 });
  }
  return {
    url: parsed.origin,
    port: number,
    public: preview.public !== false,
    token: preview.token || null
  };
}

export async function startDaytonaSandboxProcess(token, sandboxId, command, options = {}) {
  const id = validateDaytonaSandboxId(sandboxId);
  if (typeof command !== "string" || !command.trim() || command.length > 16000) {
    throw new Error("The Evechain bootstrap command is invalid.");
  }
  const details = await daytonaV2Request("/sandboxes/" + encodeURIComponent(id), token);
  const sandbox = details.sandbox || details.data || details;
  const toolboxBase = daytonaToolboxBase(sandbox.toolbox_proxy_url || sandbox.toolboxProxyUrl);
  const environment = options.env && typeof options.env === "object" ? options.env : {};
  for (const [key, value] of Object.entries(environment)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key) || /^(RLP_|DAYTONA_)/i.test(key) ||
        typeof value !== "string" || /[\\r\\n\\0]/.test(value)) {
      throw new Error("The temporary runtime bootstrap environment contains an invalid variable.");
    }
  }

  const sessionName = "evechain-node-" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  const session = await daytonaToolboxRequest(toolboxBase, id, "/processes", token, {
    method: "POST",
    timeoutMs: 30000,
    body: {
      kind: "session",
      name: sessionName,
      env: environment,
      shell: "bash",
      keepLogs: "until_cleanup",
      tag: "evechain-node"
    }
  });
  const sessionId = String(session.id || session.session_id || session.sessionId || sessionName).trim();
  if (!sessionId) throw new Error("Daytona did not return a shell session ID for the Evechain node bootstrap.");

  const process = await daytonaToolboxRequest(toolboxBase, id, "/processes?waitMs=1000&logs=text", token, {
    method: "POST",
    timeoutMs: 30000,
    body: {
      kind: "exec",
      sessionId,
      shellCommand: command,
      name: "evechain-node-bootstrap",
      keepLogs: "until_cleanup"
    }
  });
  const processId = String(process.id || process.process_id || process.processId || "").trim();
  if (!processId) {
    throw new Error("Daytona accepted the bootstrap command but did not return a process ID.");
  }
  return { processId, sessionId, sandboxId: id, status: String(process.state || process.status || "running") };
}