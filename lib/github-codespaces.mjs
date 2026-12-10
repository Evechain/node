import { saveProviderConnection } from "./provider-connections.mjs";

const API = "https://api.github.com";
const API_VERSION = "2026-03-10";
const encoder = new TextEncoder();

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function randomToken(size = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function callbackBase(request, env) {
  const configured = String(env.PUBLIC_APP_URL || "").trim();
  if (!configured) return new URL(request.url).origin;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("invalid");
    }
    return url.origin;
  } catch {
    throw fail("PUBLIC_APP_URL must be an HTTPS origin without a path.", 503);
  }
}

function codespacesStateCookie(request, state, clear = false) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return "evechain_github_codespaces_state=" + (clear ? "" : state) +
    "; HttpOnly; SameSite=Lax; Path=/api/account/oauth/github/callback; Max-Age=" +
    (clear ? 0 : 600) + secure;
}

function retryDelayMs(response, attempt) {
  const retryAfter = response?.headers?.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const parsed = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(parsed) && parsed >= 0) return Math.min(parsed, 5000);
  }
  return [500, 1200][attempt] ?? 1200;
}

function responseDiagnostics(response, method, url, raw, attempts) {
  const contentType = String(response.headers.get("content-type") || "unknown").split(";")[0];
  const requestId = response.headers.get("x-github-request-id") ||
    response.headers.get("x-request-id") ||
    response.headers.get("cf-ray");
  const server = response.headers.get("server");
  const via = response.headers.get("via");
  const excerpt = String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 180);
  return [
    "Request: " + method + " " + url.pathname + url.search,
    "HTTP " + response.status,
    "Content-Type: " + contentType,
    "Attempts: " + attempts,
    requestId ? "Request reference: " + requestId : null,
    server ? "Server: " + server : null,
    via ? "Via: " + via : null,
    excerpt ? "Response excerpt: " + excerpt : null
  ].filter(Boolean).join(" · ");
}

async function fetchJson(path, token, options = {}) {
  const url = path.startsWith("https://") ? new URL(path) : new URL(API + path);
  const method = String(options.method || "GET").toUpperCase();
  // Never automatically replay a create/other mutation after an ambiguous 5xx:
  // GitHub may have completed it before a gateway returned an error.
  const retryable = method === "GET" || method === "HEAD" || options.retryOnTransient === true;
  const maxAttempts = retryable ? 3 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetch(url.toString(), {
        method,
        headers: {
          authorization: "Bearer " + token,
          accept: "application/vnd.github+json",
          "x-github-api-version": API_VERSION,
          "user-agent": "Evechain-Node/0.2 (+https://node.evechain.org)",
          ...(options.body ? { "content-type": "application/json" } : {})
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.timeout(20000)
      });
    } catch (cause) {
      if (retryable && attempt < maxAttempts - 1) {
        await new Promise(resolve => setTimeout(resolve, [500, 1200][attempt] ?? 1200));
        continue;
      }
      const mutationNote = retryable
        ? ""
        : " Evechain did not automatically repeat this operation because GitHub may have processed it before the connection failed; check your Codespaces list before trying creation again.";
      throw fail(
        "Evechain could not reach GitHub for " + method + " " + url.pathname + url.search +
        " after " + (attempt + 1) + " attempt(s)." + mutationNote,
        503
      );
    }

    const raw = await response.text();
    let data = {};
    let invalidJson = false;
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      invalidJson = true;
    }

    const transient = response.status >= 500 && response.status <= 599;
    if (invalidJson) {
      if (retryable && attempt < maxAttempts - 1 && (response.ok || transient)) {
        await new Promise(resolve => setTimeout(resolve, retryDelayMs(response, attempt)));
        continue;
      }
      const details = responseDiagnostics(response, method, url, raw, attempt + 1);
      if (response.status === 401) {
        throw fail("GitHub rejected this token. Reconnect GitHub and grant the Codespaces permission. " + details, 401);
      }
      if (response.status === 403) {
        throw fail("GitHub blocked this request (403) without a JSON error message. Check the token's Codespaces permission and GitHub rate limits. " + details, 403);
      }
      if (response.status === 404) {
        throw fail("GitHub could not find that resource or your account does not have access to it. " + details, 404);
      }
      if (response.status === 429) {
        throw fail("GitHub rate limit reached. Wait before retrying. " + details, 429);
      }
      if (transient) {
        throw fail(
          "GitHub's Codespaces API returned an upstream server/gateway error. This is not evidence of a missing Codespaces permission; permission failures normally return HTTP 403. " +
          details + (retryable ? "" : " The operation was not retried because repeating a mutation could create a duplicate resource."),
          response.status
        );
      }
      throw fail("GitHub returned a non-JSON API response. " + details, response.ok ? 502 : response.status);
    }

    if (!response.ok) {
      const message = String(data.message || "GitHub Codespaces request failed.").slice(0, 260);
      if (transient && retryable && attempt < maxAttempts - 1) {
        await new Promise(resolve => setTimeout(resolve, retryDelayMs(response, attempt)));
        continue;
      }
      const details = responseDiagnostics(response, method, url, raw, attempt + 1);
      if (response.status === 401) throw fail("GitHub rejected this connection. Reconnect GitHub and grant the Codespaces permission. " + details, 401);
      if (response.status === 403) throw fail(message + " Check your GitHub Codespaces access, billing and token permissions. " + details, 403);
      if (response.status === 404) throw fail("GitHub could not find that repository or Codespace, or your account does not have access to it. " + details, 404);
      if (response.status === 429) throw fail("GitHub rate limit reached. Wait before retrying. " + details, 429);
      throw fail(
        "GitHub's Codespaces API returned HTTP " + response.status + " for " + method + " " +
        url.pathname + url.search + ". " + message + " " + details +
        (!retryable && transient ? " The operation was not retried because repeating a mutation could create a duplicate resource." : ""),
        response.status
      );
    }
    return data;
  }
  throw fail("GitHub did not return a usable API response for " + method + " " + url.pathname + url.search + ".", 502);
}

function normalizeCodespace(item) {
  if (!item || typeof item !== "object") return null;
  const name = String(item.name || "").trim();
  if (!name) return null;
  const repository = item.repository || {};
  const machine = item.machine || {};
  return {
    id: name,
    name,
    displayName: String(item.display_name || name).slice(0, 120),
    status: String(item.state || "unknown").toLowerCase(),
    repository: String(repository.full_name || item.repository_full_name || ""),
    repositoryId: repository.id || item.repository_id || null,
    branch: String(item.git_status?.ref || item.ref || ""),
    machine: String(machine.name || item.machine_name || ""),
    machineDisplayName: String(machine.display_name || machine.name || item.machine_name || ""),
    webUrl: typeof item.web_url === "string" ? item.web_url : null,
    createdAt: item.created_at || null,
    updatedAt: item.last_used_at || item.updated_at || null,
    idleTimeoutMinutes: Number(item.idle_timeout_minutes || 30),
    maxLifetimeHours: 12
  };
}

export async function validateGitHubCodespacesToken(token) {
  const profile = await fetchJson("/user", token);
  if (!profile?.login || !profile?.id) {
    throw fail("GitHub accepted the token but did not return an account identity.", 502);
  }
  return {
    username: String(profile.login),
    account: String(profile.login),
    id: String(profile.id),
    email: profile.email || null
  };
}

export async function listGitHubCodespaces(token) {
  const items = [];
  for (let page = 1; page <= 10; page += 1) {
    const result = await fetchJson("/user/codespaces?per_page=100&page=" + page, token);
    if (!result || !Array.isArray(result.codespaces)) {
      throw fail("GitHub returned a response without the expected Codespaces list. Check the token permissions and retry.", 502);
    }
    const batch = result.codespaces;
    items.push(...batch.map(normalizeCodespace).filter(Boolean));
    if (batch.length < 100) break;
  }
  return items;
}

export async function inspectGitHubCodespaces(token) {
  const account = await validateGitHubCodespacesToken(token);
  const sandboxes = await listGitHubCodespaces(token);
  return {
    provider: "github-codespaces",
    name: "GitHub Codespaces",
    account,
    catalogMode: "sandboxes",
    resourceType: "codespaces",
    sandboxes,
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
}

function validateCodespaceName(value) {
  const name = String(value || "").trim();
  if (!/^[a-z0-9-]{6,80}$/i.test(name)) throw fail("Enter a valid GitHub Codespace name.");
  return name;
}

function validateRepository(value) {
  const repository = String(value || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "");
  if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repository)) {
    throw fail("Enter a GitHub repository as owner/repository.");
  }
  return repository;
}

export async function createGitHubCodespace(token, request = {}) {
  const repository = validateRepository(request.repository);
  const ref = String(request.ref || "main").trim();
  if (!ref || ref.length > 200 || /[\r\n\0]/.test(ref)) throw fail("Enter a valid repository branch or ref.");
  const autoDeployNode = request.autoDeployNode === true;
  if (autoDeployNode && (repository.toLowerCase() !== "evechain/node" || ref !== "main")) {
    throw fail("Automatic Evechain node bootstrap is available only from Evechain/node on main. Choose that repository and branch, or create a regular Codespace.", 422);
  }
  const idleTimeout = Number(request.idleTimeoutMinutes || 30);
  if (!Number.isInteger(idleTimeout) || idleTimeout < 5 || idleTimeout > 240) {
    throw fail("Codespace idle timeout must be between 5 and 240 minutes.");
  }
  const requestedDisplayName = String(request.displayName || "").trim();
  if (requestedDisplayName.length > 120 || /[\r\n\0]/.test(requestedDisplayName)) {
    throw fail("Codespace display name must be 120 characters or fewer.");
  }
  const displayName = requestedDisplayName || (autoDeployNode ? "Evechain node workspace" : "Evechain temporary node workspace");

  const repositoryInfo = await fetchJson("/repos/" + repository.split("/").map(encodeURIComponent).join("/"), token);
  if (!repositoryInfo?.id || repositoryInfo.archived === true) {
    throw fail("Choose an accessible, non-archived GitHub repository.", 422);
  }

  const created = await fetchJson("/user/codespaces", token, {
    method: "POST",
    body: {
      repository_id: repositoryInfo.id,
      ref,
      idle_timeout_minutes: idleTimeout,
      retention_period_minutes: 43200,
      display_name: displayName,
      ...(autoDeployNode ? { devcontainer_path: ".devcontainer/devcontainer.json" } : {})
    }
  });
  const sandbox = normalizeCodespace(created);
  if (!sandbox) throw fail("GitHub accepted the Codespace request but did not return its name.", 502);
  return {
    sandbox: {
      ...sandbox,
      repository: sandbox.repository || repositoryInfo.full_name || repository,
      webUrl: sandbox.webUrl || created.web_url || null
    },
    accepted: true,
    maxLifetimeHours: 12,
    nodeBootstrap: autoDeployNode ? "automatic" : "manual",
    message: autoDeployNode
      ? "GitHub created an Evechain-configured Codespace. Its Dev Container will build Core and start the Node Agent when the workspace initializes."
      : "GitHub created a Codespace. It is temporary development compute; use the Evechain bootstrap command from the Codespaces manager to install a node runtime."
  };
}

export async function getGitHubCodespace(token, resourceId) {
  const name = validateCodespaceName(resourceId);
  const result = await fetchJson("/user/codespaces/" + encodeURIComponent(name), token);
  return normalizeCodespace(result);
}

export async function actOnGitHubCodespace(token, action, resourceId) {
  const name = validateCodespaceName(resourceId);
  const base = "/user/codespaces/" + encodeURIComponent(name);
  if (action === "deleteSandbox") {
    await fetchJson(base, token, { method: "DELETE" });
    return { id: name, deleted: true };
  }
  if (action === "startSandbox" || action === "resumeSandbox") {
    await fetchJson(base + "/start", token, { method: "POST" });
  } else if (action === "stopSandbox" || action === "pauseSandbox") {
    await fetchJson(base + "/stop", token, { method: "POST" });
  } else if (action !== "sandboxStatus") {
    throw fail("This GitHub Codespaces action is not supported.");
  }
  return getGitHubCodespace(token, name);
}

export async function startGitHubCodespacesOAuth(db, request, env, accountId) {
  if (!db || !accountId) throw fail("Sign in to Evechain before connecting GitHub Codespaces.", 401);
  const clientId = String(env.GITHUB_OAUTH_CLIENT_ID || "").trim();
  if (!clientId || !env.GITHUB_OAUTH_CLIENT_SECRET) {
    throw fail("GitHub OAuth is not configured on Evechain Node.", 503);
  }
  const state = randomToken(32);
  const verifier = randomToken(48);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
  const now = Date.now();
  await db.prepare("DELETE FROM evechain_oauth_states WHERE expires_at<=?").bind(now).run();
  await db.prepare(
    "INSERT INTO evechain_oauth_states (state_hash,provider,code_verifier,created_at,expires_at) VALUES (?,?,?,?,?)"
  ).bind(await sha256(state), "github", "codespaces:" + accountId + ":" + verifier, now, now + 10 * 60 * 1000).run();

  const redirectUri = callbackBase(request, env) + "/api/account/oauth/github/callback";
  const authorization = new URL("https://github.com/login/oauth/authorize");
  authorization.searchParams.set("client_id", clientId);
  authorization.searchParams.set("redirect_uri", redirectUri);
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("code_challenge", challenge);
  authorization.searchParams.set("code_challenge_method", "S256");
  authorization.searchParams.set("scope", "read:user codespace");
  return { authorizationUrl: authorization.toString(), cookie: codespacesStateCookie(request, state) };
}

export async function findGitHubCodespacesOAuthState(db, request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  if (!state) return false;
  const row = await db.prepare(
    "SELECT provider,code_verifier FROM evechain_oauth_states WHERE state_hash=? AND expires_at>? LIMIT 1"
  ).bind(await sha256(state), Date.now()).first();
  return row?.provider === "github" && String(row.code_verifier || "").startsWith("codespaces:");
}

export async function finishGitHubCodespacesOAuth(db, request, env, accountId) {
  const url = new URL(request.url);
  if (url.searchParams.get("error")) throw fail("GitHub Codespaces authorization was cancelled or denied.", 400);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const cookies = (request.headers.get("cookie") || "").split(";").map(value => value.trim());
  const browserState = cookies.find(value => value.startsWith("evechain_github_codespaces_state="))?.split("=").slice(1).join("=") || "";
  if (!state || !code || state !== browserState) {
    throw fail("The GitHub Codespaces authorization state is invalid or expired. Start again.", 403);
  }
  const stateHash = await sha256(state);
  const saved = await db.prepare(
    "SELECT code_verifier FROM evechain_oauth_states WHERE state_hash=? AND provider='github' AND expires_at>? LIMIT 1"
  ).bind(stateHash, Date.now()).first();
  const savedParts = String(saved?.code_verifier || "").split(":");
  if (savedParts.length !== 3 || savedParts[0] !== "codespaces" || savedParts[1] !== accountId || !savedParts[2]) {
    throw fail("The GitHub Codespaces authorization is not bound to this Evechain account or has expired. Start again.", 403);
  }
  await db.prepare("DELETE FROM evechain_oauth_states WHERE state_hash=?").bind(stateHash).run();

  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      client_id: env.GITHUB_OAUTH_CLIENT_ID,
      client_secret: env.GITHUB_OAUTH_CLIENT_SECRET,
      code,
      redirect_uri: callbackBase(request, env) + "/api/account/oauth/github/callback",
      code_verifier: savedParts[2]
    }),
    signal: AbortSignal.timeout(15000)
  });
  const tokenBody = await tokenResponse.text();
  let token = {};
  try {
    token = tokenBody ? JSON.parse(tokenBody) : {};
  } catch {
    // GitHub's OAuth token endpoint can also return its documented form-encoded
    // response. Accept both representations instead of treating a valid grant
    // as a malformed API response.
    token = Object.fromEntries(new URLSearchParams(tokenBody).entries());
  }
  if (!tokenResponse.ok || !token.access_token) {
    const reason = String(token.error_description || token.error || "").slice(0, 180);
    throw fail(
      reason
        ? "GitHub OAuth could not complete the Codespaces grant: " + reason
        : "GitHub could not complete the Codespaces connection. Check the OAuth application and try again.",
      tokenResponse.status >= 400 && tokenResponse.status < 500 ? tokenResponse.status : 502
    );
  }
  const grantedScopes = String(token.scope || "").split(/[\s,]+/).filter(Boolean);
  if (grantedScopes.length && !grantedScopes.includes("codespace")) {
    throw fail("GitHub connected the account but did not grant Codespaces access. Reconnect and approve the Codespaces permission.", 403);
  }
  const account = await validateGitHubCodespacesToken(token.access_token);
  const connection = await saveProviderConnection(
    db, env, accountId, "github-codespaces", token.access_token, account, "sandboxes"
  );
  return {
    account,
    connection,
    clearCookie: codespacesStateCookie(request, "", true)
  };
}
