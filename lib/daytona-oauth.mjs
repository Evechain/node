import {
  decryptProviderSecret,
  encryptProviderSecret,
  saveProviderConnection
} from "./provider-connections.mjs";
import { inspectProvider } from "./cloud-providers.mjs";

const DAYTONA_API = "https://api.daytona.com";
const FLOW_PURPOSE = flowId => "daytona-device:" + flowId;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function safeText(value, max = 240) {
  return String(value || "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

function httpsUrl(value, label, issuerHost = null) {
  let parsed;
  try { parsed = new URL(value); } catch {
    throw fail("Daytona returned an invalid " + label + " URL.", 502);
  }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password ||
      parsed.hash || (issuerHost && parsed.host.toLowerCase() !== issuerHost.toLowerCase())) {
    throw fail("Daytona returned an unsafe " + label + " URL. Sign-in was stopped before credentials were sent.", 502);
  }
  return parsed;
}

async function fetchJson(url, options = {}, label = "Daytona") {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      redirect: "manual",
      signal: options.signal || AbortSignal.timeout(15000),
      headers: {
        Accept: "application/json",
        ...(options.headers || {})
      }
    });
  } catch {
    throw fail(label + " could not be reached. Check the connection and retry.", 503);
  }
  if (response.status >= 300 && response.status < 400) {
    throw fail(label + " attempted an unexpected redirect. Evechain stopped the request to protect the authorization credentials.", 502);
  }
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch {
    throw fail(label + " returned an unreadable response.", 502);
  }
  if (!response.ok) {
    const code = safeText(body.code || body.error || body.error_code, 80);
    const detail = safeText(body.message || body.error_description || body.detail || code, 240);
    if (response.status === 401) {
      throw fail(label + " rejected the signed-in session (401 Unauthorized). Sign in to Daytona again.", 401);
    }
    if (response.status === 403) {
      throw Object.assign(
        fail(label + " authenticated your Daytona account but denied this operation (403 Forbidden)." +
          (detail ? " Daytona says: " + detail : ""), 403),
        { providerCode: code || null }
      );
    }
    if (response.status === 429) throw fail(label + " rate limit reached. Wait briefly and retry.", 429);
    if (response.status >= 500) throw fail(label + " is temporarily unavailable. Retry shortly.", 503);
    throw Object.assign(fail(label + " request failed (" + response.status + ")." +
      (detail ? " Daytona says: " + detail : ""), response.status), { providerCode: code || null });
  }
  return body;
}

function issuerDiscoveryUrl(issuer) {
  const base = httpsUrl(issuer, "OIDC issuer");
  base.pathname = base.pathname.replace(/\/+$/, "") + "/.well-known/openid-configuration";
  base.search = "";
  return base;
}

function extractItems(payload, keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

async function listAllPages(path, accessToken, collectionKey) {
  let cursor = "";
  const rows = [];
  const seen = new Set();
  for (let page = 0; page < 20; page += 1) {
    const url = new URL(DAYTONA_API + path);
    url.searchParams.set("limit", "200");
    if (cursor) url.searchParams.set("cursor", cursor);
    const payload = await fetchJson(url, {
      headers: { Authorization: "Bearer " + accessToken }
    }, "Daytona account API");
    rows.push(...extractItems(payload, [collectionKey, "items", "data"]));
    const next = payload.next_cursor || payload.nextCursor || null;
    if (!next) return rows;
    if (seen.has(next)) throw fail("Daytona repeated a pagination cursor while listing your projects.", 502);
    seen.add(next);
    cursor = String(next);
  }
  throw fail("Daytona returned too many pages of account resources. Narrow the account selection and retry.", 502);
}

function selectDefaultProject(projects, organization) {
  if (!projects.length) throw fail("Your Daytona organization does not contain a project yet. Create a project in Daytona and reconnect.", 409);
  const membershipDefault = String(
    organization?.membership?.default_project_id ||
    organization?.membership?.defaultProjectId ||
    ""
  );
  return projects.find(project => String(project.id || "") === membershipDefault) ||
    projects.find(project => project.default === true) ||
    projects.find(project => String(project.name || "").toLowerCase() === "default") ||
    projects[0];
}

async function createRestrictedProjectKey({ accessToken, projectId, accountId }) {
  const apiKeyName = "Evechain Node " + String(accountId).replace(/[^a-z0-9]/gi, "").slice(-8) +
    " " + Date.now().toString(36);
  const payload = await fetchJson(
    DAYTONA_API + "/projects/" + encodeURIComponent(projectId) + "/api-keys",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + accessToken,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name: apiKeyName,
        project_permissions: ["write:sandboxes", "delete:sandboxes", "read:images"],
        sync_to_v0: true
      })
    },
    "Daytona project-key creation"
  );
  const token = typeof payload.token === "string" ? payload.token : "";
  if (payload.project_id && String(payload.project_id) !== projectId) {
    throw fail("Daytona returned a project key for a different project. Evechain did not save it.", 502);
  }
  if (!token.startsWith("dtn_") || token.length < 32 || /\s/.test(token)) {
    throw fail("Daytona signed you in but did not return a valid one-time project key. No provider connection was saved.", 502);
  }
  return { token, keyId: payload.id || null, keyName: payload.name || apiKeyName };
}

async function revokeMintedProjectKey(accessToken, projectId, keyId) {
  if (!keyId) return;
  await fetchJson(
    DAYTONA_API + "/projects/" + encodeURIComponent(projectId) + "/api-keys/" + encodeURIComponent(keyId),
    { method: "DELETE", headers: { Authorization: "Bearer " + accessToken } },
    "Daytona unused project-key cleanup"
  ).catch(() => undefined);
}

async function completeDaytonaConnection({ db, env, accountId, accessToken }) {
  if (typeof accessToken !== "string" || accessToken.length < 20 || accessToken.length > 16384 ||
      !/^[\x21-\x7e]+$/.test(accessToken)) {
    throw fail("Daytona returned an invalid sign-in token. Start the connection again.", 502);
  }

  const me = await fetchJson(DAYTONA_API + "/me", {
    headers: { Authorization: "Bearer " + accessToken }
  }, "Daytona account");
  const organizations = await listAllPages("/orgs", accessToken, "organizations");
  if (!organizations.length) {
    throw fail("Daytona authenticated you, but this account has no organizations. Create or join a Daytona organization first.", 409);
  }
  const organization = organizations.find(item => item.personal === true) || organizations[0];
  const organizationId = String(organization.id || "").trim();
  if (!organizationId) throw fail("Daytona returned an organization without an ID.", 502);

  const projects = await listAllPages(
    "/orgs/" + encodeURIComponent(organizationId) + "/projects",
    accessToken,
    "projects"
  );
  const project = selectDefaultProject(projects, organization);
  const projectId = String(project.id || "").trim();
  if (!projectId) throw fail("Daytona returned a project without an ID.", 502);

  let minted;
  try {
    minted = await createRestrictedProjectKey({ accessToken, projectId, accountId });
  } catch (error) {
    if (Number(error?.status || 0) === 403) {
      throw Object.assign(
        fail(
          "Daytona sign-in succeeded, and Evechain found your default project, but Daytona would not let this account create an application key. " +
          "Your Daytona member role needs write:project_api_keys and must be allowed to grant write:sandboxes, delete:sandboxes and read:images. " +
          "Ask the organization owner to grant those permissions, then connect again. " +
          (error.message || ""),
          403
        ),
        { providerCode: error.providerCode || null }
      );
    }
    throw error;
  }

  let result;
  let connection;
  try {
    result = await inspectProvider("daytona", minted.token, { apiVersion: "v2" });
    result.canCreateSandbox = result.canCreateSandbox ?? result.createAllowed ?? result.createAvailable ?? false;
    if (result.account?.projectId && String(result.account.projectId) !== projectId) {
      throw fail("Daytona authenticated the new key against a different project than the one Evechain selected. The key was not saved.", 502);
    }
    const accountForStorage = {
      ...(result.account && typeof result.account === "object" ? result.account : {}),
      account: organization.name || "Daytona organization",
      organizationId,
      project: project.name || "Daytona project",
      projectId,
      apiVersion: "v2",
      authenticatedBy: "daytona-oauth"
    };
    connection = await saveProviderConnection(
      db, env, accountId, "daytona", minted.token, accountForStorage, result.catalogMode, "v2"
    );
  } catch (error) {
    // If verification or encrypted persistence fails after key creation,
    // revoke the new key with the still-live OIDC session. No unusable or
    // orphaned project key should be left in the Daytona project.
    await revokeMintedProjectKey(accessToken, projectId, minted.keyId);
    throw error;
  }

  const account = {
    ...(result.account && typeof result.account === "object" ? result.account : {}),
    account: organization.name || "Daytona organization",
    organizationId,
    project: project.name || "Daytona project",
    projectId,
    apiVersion: "v2",
    authenticatedBy: "daytona-oauth"
  };
  return {
    ...result,
    account,
    apiVersion: "v2",
    authMethod: "daytona-oauth",
    keyName: minted.keyName,
    connection,
    identity: {
      email: me.email || me.user?.email || null,
      organization: organization.name || "Daytona organization",
      project: project.name || "Daytona project"
    }
  };
}

export async function startDaytonaDeviceAuthorization(db, env, accountId) {
  if (!db || !accountId) throw fail("Sign in to Evechain before connecting Daytona.", 401);

  const config = await fetchJson(DAYTONA_API + "/config", {}, "Daytona configuration");
  const oidc = config.oidc;
  const clientId = String(oidc?.cli_client_id || "").trim();
  const issuer = String(oidc?.issuer || "").trim();
  if (!oidc || !clientId || !issuer) {
    throw fail("This Daytona deployment does not publish a native CLI sign-in client. Use the API-key connection as a fallback.", 501);
  }

  const issuerUrl = httpsUrl(issuer, "OIDC issuer");
  const discovery = await fetchJson(issuerDiscoveryUrl(issuerUrl.toString()), {}, "Daytona sign-in discovery");
  const authorizationEndpoint = httpsUrl(discovery.authorization_endpoint, "authorization", issuerUrl.host);
  const tokenEndpoint = httpsUrl(discovery.token_endpoint, "token", issuerUrl.host);
  let deviceEndpointValue = discovery.device_authorization_endpoint;
  if (!deviceEndpointValue && String(oidc.provider || "").toLowerCase() === "workos") {
    deviceEndpointValue = authorizationEndpoint.toString().replace(/\/+$/, "") + "/device";
  }
  if (!deviceEndpointValue) {
    throw fail("Daytona's sign-in provider does not advertise device authorization. Use the browser login on a supported client or the API-key connection.", 501);
  }
  const deviceEndpoint = httpsUrl(deviceEndpointValue, "device authorization", issuerUrl.host);

  const scopes = String(oidc.scope || "openid profile email")
    .split(/\s+/).filter(Boolean);
  if (!scopes.includes("offline_access")) scopes.push("offline_access");
  const form = new URLSearchParams({ client_id: clientId, scope: scopes.join(" ") });
  if (typeof oidc.audience === "string" && oidc.audience.trim()) {
    form.set("audience", oidc.audience.trim());
  }
  const device = await fetchJson(deviceEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString()
  }, "Daytona device authorization");

  const deviceCode = String(device.device_code || "");
  const userCode = safeText(device.user_code, 64);
  const verificationUri = String(device.verification_uri || "");
  const verificationUriComplete = String(device.verification_uri_complete || "");
  const expiresIn = Math.min(1800, Math.max(60, Number(device.expires_in) || 600));
  const intervalSeconds = Math.min(30, Math.max(5, Number(device.interval) || 5));
  if (!deviceCode || deviceCode.length > 4096 || !userCode || !verificationUri) {
    throw fail("Daytona returned an incomplete device-authorization response.", 502);
  }
  const verifiedUri = httpsUrl(verificationUri, "verification");
  const completeUri = verificationUriComplete
    ? httpsUrl(verificationUriComplete, "verification")
    : null;
  const flowId = crypto.randomUUID();
  const encrypted = await encryptProviderSecret(env, accountId, FLOW_PURPOSE(flowId), deviceCode);
  const now = Date.now();
  await db.prepare("DELETE FROM evechain_daytona_device_flows WHERE expires_at<=?")
    .bind(now).run();
  await db.prepare(
    "INSERT INTO evechain_daytona_device_flows " +
    "(flow_id,account_id,issuer,token_endpoint,client_id,audience,scope,device_code_ciphertext,device_code_iv," +
    "verification_uri,verification_uri_complete,user_code,expires_at,interval_seconds,last_polled_at,created_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(
    flowId, accountId, issuerUrl.toString(), tokenEndpoint.toString(), clientId,
    typeof oidc.audience === "string" ? oidc.audience : null, scopes.join(" "),
    encrypted.ciphertext, encrypted.iv, verifiedUri.toString(),
    completeUri?.toString() || null, userCode, now + expiresIn * 1000,
    intervalSeconds, 0, now
  ).run();

  return {
    flowId,
    verificationUri: verifiedUri.toString(),
    verificationUriComplete: completeUri?.toString() || null,
    userCode,
    expiresIn,
    intervalSeconds
  };
}

export async function pollDaytonaDeviceAuthorization(db, env, accountId, flowId) {
  if (!db || !accountId || typeof flowId !== "string" || !/^[0-9a-f-]{36}$/i.test(flowId)) {
    throw fail("A valid Daytona authorization flow is required.");
  }
  const row = await db.prepare(
    "SELECT flow_id,issuer,token_endpoint,client_id,audience,scope,device_code_ciphertext,device_code_iv," +
    "expires_at,interval_seconds,last_polled_at FROM evechain_daytona_device_flows " +
    "WHERE flow_id=? AND account_id=? LIMIT 1"
  ).bind(flowId, accountId).first();
  if (!row) throw fail("This Daytona sign-in request is no longer active. Start again.", 404);

  const now = Date.now();
  if (Number(row.expires_at) <= now) {
    await db.prepare("DELETE FROM evechain_daytona_device_flows WHERE flow_id=? AND account_id=?")
      .bind(flowId, accountId).run();
    throw fail("The Daytona sign-in code expired. Start the connection again.", 410);
  }
  const intervalSeconds = Math.min(60, Math.max(5, Number(row.interval_seconds) || 5));
  const lastPolledAt = Number(row.last_polled_at) || 0;
  const remainingSeconds = Math.ceil((intervalSeconds * 1000 - (now - lastPolledAt)) / 1000);
  if (remainingSeconds > 0) {
    return { status: "pending", intervalSeconds: remainingSeconds };
  }
  await db.prepare(
    "UPDATE evechain_daytona_device_flows SET last_polled_at=? WHERE flow_id=? AND account_id=?"
  ).bind(now, flowId, accountId).run();

  const deviceCode = await decryptProviderSecret(
    env, accountId, FLOW_PURPOSE(flowId), row.device_code_ciphertext, row.device_code_iv
  );
  const form = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    client_id: row.client_id,
    device_code: deviceCode
  });
  let response;
  try {
    response = await fetch(row.token_endpoint, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw fail("Daytona sign-in could not be reached. Retry the connection.", 503);
  }
  if (response.status >= 300 && response.status < 400) {
    throw fail("Daytona sign-in attempted an unexpected redirect. Authorization was stopped.", 502);
  }
  const raw = await response.text();
  let tokenResponse = {};
  try { tokenResponse = raw ? JSON.parse(raw) : {}; } catch {
    throw fail("Daytona sign-in returned an unreadable response.", 502);
  }

  if (!response.ok) {
    const oauthError = String(tokenResponse.error || "");
    if (oauthError === "authorization_pending") {
      return { status: "pending", intervalSeconds };
    }
    if (oauthError === "slow_down") {
      const nextInterval = Math.min(60, intervalSeconds + 5);
      await db.prepare(
        "UPDATE evechain_daytona_device_flows SET interval_seconds=? WHERE flow_id=? AND account_id=?"
      ).bind(nextInterval, flowId, accountId).run();
      return { status: "pending", intervalSeconds: nextInterval };
    }
    if (oauthError === "expired_token" || oauthError === "access_denied") {
      await db.prepare("DELETE FROM evechain_daytona_device_flows WHERE flow_id=? AND account_id=?")
        .bind(flowId, accountId).run();
      throw fail(oauthError === "expired_token"
        ? "The Daytona sign-in code expired. Start the connection again."
        : "Daytona sign-in was denied. Start again when you are ready.", oauthError === "expired_token" ? 410 : 403);
    }
    const detail = safeText(tokenResponse.error_description || oauthError || "authorization failed");
    throw fail("Daytona sign-in failed. " + detail, 401);
  }

  const accessToken = String(tokenResponse.access_token || "");
  const refreshToken = String(tokenResponse.refresh_token || "");
  await db.prepare("DELETE FROM evechain_daytona_device_flows WHERE flow_id=? AND account_id=?")
    .bind(flowId, accountId).run();
  if (!accessToken || !refreshToken || /\s/.test(accessToken) || /\s/.test(refreshToken)) {
    throw fail("Daytona approved the sign-in but did not return the access and refresh tokens needed for a persistent connection.", 502);
  }

  const result = await completeDaytonaConnection({ db, env, accountId, accessToken });
  return { status: "connected", result };
}
