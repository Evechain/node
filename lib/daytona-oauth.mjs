import {
  decryptProviderSecret,
  encryptProviderSecret,
  getProviderConnection,
  getProviderConnectionCredential,
  saveProviderConnection
} from "./provider-connections.mjs";
import { inspectProvider } from "./cloud-providers.mjs";

const DAYTONA_API = "https://api.daytona.com";
const OAUTH_CREDENTIAL_PREFIX = "evechain-daytona-oauth:v1:";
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

async function exchangeDaytonaProjectToken(oidcAccessToken, projectId) {
  if (typeof oidcAccessToken !== "string" || oidcAccessToken.length < 20 ||
      typeof projectId !== "string" || !projectId.trim()) {
    throw fail("A signed-in Daytona session and project are required for token exchange.", 400);
  }
  const payload = await fetchJson(DAYTONA_API + "/auth/token", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + oidcAccessToken,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: oidcAccessToken,
      subject_token_type: "urn:ietf:params:oauth:token-type:access_token",
      project_id: projectId
    })
  }, "Daytona project-token exchange");
  const token = typeof payload.access_token === "string" ? payload.access_token : "";
  if (token.length < 40 || token.length > 16384 || /\s/.test(token) ||
      (payload.token_type && String(payload.token_type).toLowerCase() !== "bearer")) {
    throw fail("Daytona approved your sign-in but did not return a valid short-lived project token. No provider connection was saved.", 502);
  }
  return token;
}

function encodeDaytonaOAuthCredential(session) {
  return OAUTH_CREDENTIAL_PREFIX + JSON.stringify(session);
}

function decodeDaytonaOAuthCredential(raw) {
  if (typeof raw !== "string" || !raw.startsWith(OAUTH_CREDENTIAL_PREFIX)) return null;
  let session;
  try {
    session = JSON.parse(raw.slice(OAUTH_CREDENTIAL_PREFIX.length));
  } catch {
    throw fail("The saved Daytona sign-in session is invalid. Reconnect Daytona.", 503);
  }
  if (!session || session.version !== 1 || session.authMethod !== "daytona-oauth" ||
      typeof session.issuer !== "string" || typeof session.tokenEndpoint !== "string" ||
      typeof session.clientId !== "string" || typeof session.projectId !== "string" ||
      typeof session.refreshToken !== "string" || !session.refreshToken ||
      typeof session.organizationId !== "string" || !session.organizationId) {
    throw fail("The saved Daytona sign-in session is incomplete. Reconnect Daytona.", 503);
  }
  const issuer = httpsUrl(session.issuer, "saved OIDC issuer");
  httpsUrl(session.tokenEndpoint, "saved token", issuer.host);
  return session;
}

async function completeDaytonaConnection({
  db, env, accountId, accessToken, refreshToken, expiresIn,
  issuer, tokenEndpoint, clientId, audience, scope
}) {
  if (typeof accessToken !== "string" || accessToken.length < 20 || accessToken.length > 16384 ||
      !/^[\x21-\x7e]+$/.test(accessToken) ||
      typeof refreshToken !== "string" || refreshToken.length < 8 || refreshToken.length > 16384 ||
      /\s/.test(refreshToken)) {
    throw fail("Daytona approved the sign-in but did not return a valid persistent session. Start the connection again.", 502);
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

  // This token inherits the signed-in user's project permissions. No permanent
  // project API key is created and write:project_api_keys is not required.
  const projectToken = await exchangeDaytonaProjectToken(accessToken, projectId);
  const inspectOptions = {
    apiVersion: "v2",
    daytonaAuthMethod: "oauth",
    projectId,
    organizationId,
    organizationName: organization.name || "Daytona organization",
    projectName: project.name || "Daytona project"
  };
  const result = await inspectProvider("daytona", projectToken, inspectOptions);
  if (result.account?.projectId && String(result.account.projectId) !== projectId) {
    throw fail("Daytona returned sandbox access for a different project than the one Evechain selected. No provider connection was saved.", 502);
  }

  const session = {
    version: 1,
    authMethod: "daytona-oauth",
    issuer: httpsUrl(issuer, "OIDC issuer").toString(),
    tokenEndpoint: httpsUrl(tokenEndpoint, "token", new URL(issuer).host).toString(),
    clientId,
    audience: audience || null,
    scope: scope || null,
    accessToken,
    accessTokenExpiresAt: Date.now() + Math.max(60, Number(expiresIn) || 300) * 1000,
    refreshToken,
    organizationId,
    organizationName: organization.name || "Daytona organization",
    projectId,
    projectName: project.name || "Daytona project",
    email: me.email || me.user?.email || null
  };
  const account = {
    ...(result.account && typeof result.account === "object" ? result.account : {}),
    account: session.organizationName,
    organizationId,
    project: session.projectName,
    projectId,
    email: session.email,
    apiVersion: "v2",
    authenticatedBy: "daytona-oauth"
  };
  const connection = await saveProviderConnection(
    db, env, accountId, "daytona", encodeDaytonaOAuthCredential(session), account, "sandboxes", "v2"
  );
  return {
    ...result,
    account,
    apiVersion: "v2",
    authMethod: "daytona-oauth",
    connection,
    identity: {
      email: session.email,
      organization: session.organizationName,
      project: session.projectName
    }
  };
}

/**
 * Resolve a stored Daytona connection. OAuth credentials are refreshed before
 * expiry, then exchanged for a short-lived project token for each request.
 * Manually entered API keys continue to work unchanged.
 */
export async function getDaytonaApiCredential(db, env, accountId) {
  const connection = await getProviderConnection(db, accountId, "daytona");
  if (!connection) throw fail("This Daytona account is not connected to your Evechain workspace.", 409);
  const raw = await getProviderConnectionCredential(db, env, accountId, "daytona");
  if (!raw) throw fail("Connect and verify your Daytona account first.", 409);

  let session = decodeDaytonaOAuthCredential(raw);
  if (!session) {
    return {
      credential: raw,
      options: { apiVersion: connection.apiVersion || (raw.startsWith("dtn_") ? "v2" : "v0") },
      connection
    };
  }

  if (!session.accessToken || Number(session.accessTokenExpiresAt || 0) <= Date.now() + 60000) {
    const issuer = httpsUrl(session.issuer, "saved OIDC issuer");
    const tokenUrl = httpsUrl(session.tokenEndpoint, "saved token", issuer.host);
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: session.clientId,
      refresh_token: session.refreshToken
    });
    if (session.audience) form.set("audience", String(session.audience));
    let refreshed = null;
    try {
      refreshed = await fetchJson(tokenUrl.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString()
      }, "Daytona session refresh");
    } catch (error) {
      if (Number(error?.status || 0) === 400 || Number(error?.status || 0) === 401) {
        // Concurrent calls can rotate refresh tokens; prefer a newer saved
        // session before requiring a fresh interactive sign-in.
        const latestRaw = await getProviderConnectionCredential(db, env, accountId, "daytona");
        const latest = decodeDaytonaOAuthCredential(latestRaw);
        if (latest &&
            (latest.accessToken !== session.accessToken || latest.refreshToken !== session.refreshToken) &&
            Number(latest.accessTokenExpiresAt || 0) > Date.now() + 60000) {
          session = latest;
        } else {
          throw fail("Your Daytona sign-in has expired or was revoked. Reconnect Daytona to continue.", 401);
        }
      } else {
        throw error;
      }
    }

    if (refreshed) {
      const nextAccessToken = typeof refreshed.access_token === "string" ? refreshed.access_token : "";
      if (nextAccessToken.length < 20 || nextAccessToken.length > 16384 || /\s/.test(nextAccessToken)) {
        throw fail("Daytona could not refresh your sign-in session. Reconnect Daytona.", 401);
      }
      session.accessToken = nextAccessToken;
      session.accessTokenExpiresAt = Date.now() + Math.max(60, Number(refreshed.expires_in) || 300) * 1000;
      if (typeof refreshed.refresh_token === "string" && refreshed.refresh_token.length >= 8) {
        session.refreshToken = refreshed.refresh_token;
      }
      const account = {
        account: session.organizationName,
        organizationId: session.organizationId,
        project: session.projectName,
        projectId: session.projectId,
        email: session.email,
        apiVersion: "v2",
        authenticatedBy: "daytona-oauth"
      };
      await saveProviderConnection(
        db, env, accountId, "daytona", encodeDaytonaOAuthCredential(session), account, "sandboxes", "v2"
      );
    }
  }

  const credential = await exchangeDaytonaProjectToken(session.accessToken, session.projectId);
  return {
    credential,
    options: {
      apiVersion: "v2",
      daytonaAuthMethod: "oauth",
      projectId: session.projectId,
      organizationId: session.organizationId,
      organizationName: session.organizationName,
      projectName: session.projectName
    },
    connection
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

  const result = await completeDaytonaConnection({
    db, env, accountId, accessToken, refreshToken,
    expiresIn: tokenResponse.expires_in,
    issuer: row.issuer,
    tokenEndpoint: row.token_endpoint,
    clientId: row.client_id,
    audience: row.audience,
    scope: row.scope
  });
  return { status: "connected", result };
}
