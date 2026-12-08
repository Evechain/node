export function parseJsonCredentials(raw, providerName, required) {
  let value;
  try { value = JSON.parse(raw); }
  catch { throw new Error(providerName + " requires a JSON credential bundle. Follow the exact field names shown in the connection form."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(providerName + " credentials must be a JSON object.");
  for (const key of required) {
    if (typeof value[key] !== "string" || !value[key].trim()) throw new Error(providerName + ' credentials are missing "' + key + '".');
  }
  return value;
}

export async function jsonRequest(url, options = {}, providerName = "Cloud provider") {
  const response = await fetch(url, {
    ...options,
    headers: { accept: "application/json", ...(options.headers || {}) },
    signal: AbortSignal.timeout(20000)
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch {
    if (response.ok) throw new Error(providerName + " returned an unexpected response format.");
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error(providerName + " rejected these credentials or their permissions. Check the key, project and read-access scope.");
    if (response.status === 429) throw new Error(providerName + " rate limit reached. Wait briefly and retry.");
    if (response.status >= 500) throw new Error(providerName + " API is temporarily unavailable.");
    throw new Error(providerName + " API request failed (" + response.status + ").");
  }
  return data;
}

export function listFrom(data, keys = []) {
  if (Array.isArray(data)) return data;
  for (const key of keys) if (Array.isArray(data?.[key])) return data[key];
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}
export function region(id, name) { return { id: String(id || name || "unknown"), name: String(name || id || "Unknown region") }; }
export function plan(id, name, cpu, memoryMb, diskGb, priceMonthly = null) {
  const numericOrNull = value => value === null || value === undefined || value === ""
    ? null
    : Number.isFinite(Number(value)) ? Number(value) : null;
  return {
    id: String(id || name || "unknown"),
    name: String(name || id || "Server plan"),
    vcpus: numericOrNull(cpu),
    memoryMb: numericOrNull(memoryMb),
    diskGb: numericOrNull(diskGb),
    priceMonthly: priceMonthly ?? null
  };
}
export function bytes(value) { return new TextEncoder().encode(value); }
export function base64(value) {
  const input = typeof value === "string" ? bytes(value) : value;
  let binary = "";
  for (let i = 0; i < input.length; i += 0x8000) binary += String.fromCharCode(...input.subarray(i, i + 0x8000));
  return btoa(binary);
}
export function fromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
export async function digest(value, algorithm = "SHA-256") { return new Uint8Array(await crypto.subtle.digest(algorithm, bytes(value))); }
export async function hmac(keyBytes, value, algorithm = "SHA-256") {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: algorithm }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes(value)));
}
export function hex(value) { return [...value].map(b => b.toString(16).padStart(2, "0")).join(""); }
export async function rsaSign(privateKeyPem, content) {
  const clean = privateKeyPem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, "");
  const keyData = fromBase64(clean);
  const key = await crypto.subtle.importKey("pkcs8", keyData, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, bytes(content)));
}
export function xmlTags(xml, tag) {
  return [...xml.matchAll(new RegExp("<" + tag + ">([^<]*)</" + tag + ">", "gi"))].map(x => x[1]);
}
export function xmlBlocks(xml, tag) {
  return [...xml.matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "gi"))].map(x => x[1]);
}
export function xmlTopLevelItemBlocks(xml, containerTag) {
  const container = new RegExp("<" + containerTag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + containerTag + ">", "i").exec(xml);
  if (!container) return [];
  const body = container[1];
  const tags = /<\\/?item(?:\\s[^>]*)?>/gi;
  const blocks = [];
  let depth = 0;
  let start = -1;
  let match;
  while ((match = tags.exec(body))) {
    const closing = match[0].startsWith("</");
    if (!closing) {
      if (depth === 0) start = tags.lastIndex;
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        blocks.push(body.slice(start, match.index));
        start = -1;
      }
    }
  }
  return blocks;
}
export async function googleAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const jwtHeader = base64(JSON.stringify({ alg: "RS256", typ: "JWT" })).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const jwtClaims = base64(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/compute.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3500
  })).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const unsigned = jwtHeader + "." + jwtClaims;
  const signature = await rsaSign(serviceAccount.private_key, unsigned);
  const assertion = unsigned + "." + base64(signature).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const form = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form.toString(),
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error("Google Cloud could not exchange this service-account key for a read-only access token.");
  return data.access_token;
}
export async function awsRequest(credentials, service, action, params = {}) {
  const regionName = credentials.region || "us-east-1";
  const host = service === "sts" ? "sts." + regionName + ".amazonaws.com" : "ec2." + regionName + ".amazonaws.com";
  const body = new URLSearchParams({ Action: action, Version: service === "sts" ? "2011-06-15" : "2016-11-15", ...params }).toString();
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const shortDate = amzDate.slice(0, 8);
  const payloadHash = hex(await digest(body));
  const canonicalHeaders = "content-type:application/x-www-form-urlencoded\nhost:" + host + "\nx-amz-content-sha256:" + payloadHash + "\nx-amz-date:" + amzDate + "\n";
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = "POST\n/\n\n" + canonicalHeaders + signedHeaders + "\n" + payloadHash;
  const scope = shortDate + "/" + regionName + "/" + service + "/aws4_request";
  const stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + hex(await digest(canonicalRequest));
  const kDate = await hmac(bytes("AWS4" + credentials.secretAccessKey), shortDate);
  const kRegion = await hmac(kDate, regionName);
  const kService = await hmac(kRegion, service);
  const kSigning = await hmac(kService, "aws4_request");
  const signature = hex(await hmac(kSigning, stringToSign));
  const authorization = "AWS4-HMAC-SHA256 Credential=" + credentials.accessKeyId + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;
  const response = await fetch("https://" + host + "/", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      authorization
    },
    body,
    signal: AbortSignal.timeout(20000)
  });
  const xml = await response.text();
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? "AWS rejected the access key or its IAM permissions. Allow STS GetCallerIdentity and EC2 Describe operations."
    : "AWS " + service + " request failed (" + response.status + ").");
  return xml;
}
export async function ociRequest(credentials, path) {
  const host = "iaas." + credentials.region + ".oraclecloud.com";
  const url = "https://" + host + "/20160918" + path;
  const parsed = new URL(url);
  const date = new Date().toUTCString();
  const target = "get " + parsed.pathname + parsed.search;
  const signingString = "date: " + date + "\n(request-target): " + target + "\nhost: " + host;
  const signature = base64(await rsaSign(credentials.privateKey, signingString));
  const keyId = credentials.tenancy + "/" + credentials.user + "/" + credentials.fingerprint;
  return jsonRequest(url, {
    headers: {
      date,
      authorization: 'Signature version="1",keyId="' + keyId + '",algorithm="rsa-sha256",headers="date (request-target) host",signature="' + signature + '"'
    }
  }, "Oracle Cloud");
}
export async function azureAccessToken(credentials) {
  const form = new URLSearchParams({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    grant_type: "client_credentials",
    scope: "https://management.azure.com/.default"
  });
  const response = await fetch("https://login.microsoftonline.com/" + encodeURIComponent(credentials.tenantId) + "/oauth2/v2.0/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form.toString(),
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error("Azure could not authenticate this service principal. Check its tenant, client secret and subscription Reader access.");
  return data.access_token;
}
