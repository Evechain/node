const COOKIE_NAME = "evechain_account_session";
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_ABSOLUTE_DURATION_MS = 180 * 24 * 60 * 60 * 1000;
const SESSION_TOUCH_INTERVAL_MS = 15 * 60 * 1000;
// Cloudflare Workers Web Crypto rejects PBKDF2 counts above 100,000.
const PASSWORD_ITERATIONS = 100_000;
const encoder = new TextEncoder();

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
function base64Url(bytes) {
  return toBase64(bytes).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function cookieToken(request) {
  const cookies = request.headers.get("cookie") || "";
  const part = cookies.split(";").map(value => value.trim()).find(value => value.startsWith(COOKIE_NAME + "="));
  return part ? part.slice(COOKIE_NAME.length + 1) : null;
}
async function digestHex(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
async function derivePassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name:"PBKDF2", salt, iterations:PASSWORD_ITERATIONS, hash:"SHA-256" }, key, 256);
  return new Uint8Array(bits);
}
function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index=0; index<left.length; index+=1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export function requireSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) throw Object.assign(new Error("Request origin is required."), {status:403});
  try {
    const expected = new URL(request.url).origin;
    if (new URL(origin).origin !== origin || origin !== expected) throw new Error("origin mismatch");
  } catch {
    throw Object.assign(new Error("Cross-origin account requests are not allowed."), {status:403});
  }
}

export async function accountSchemaReady(db) {
  if (!db) return false;
  try {
    const result = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('evechain_accounts','evechain_account_sessions','evechain_account_identities','evechain_oauth_states','evechain_verifications','evechain_provider_connections')").all();
    const names = new Set((result.results || []).map(row=>row.name));
    return ['evechain_accounts','evechain_account_sessions','evechain_account_identities','evechain_oauth_states','evechain_verifications','evechain_provider_connections'].every(name=>names.has(name));
  } catch { return false; }
}

export async function getAccountFromToken(db, token) {
  if (!db || typeof token !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const tokenHash = await digestHex(token);
  const now = Date.now();
  const row = await db.prepare(
    "SELECT a.id, a.email, a.display_name, a.created_at, a.phone_e164, a.email_verified_at, a.phone_verified_at, " +
    "s.last_seen_at, s.expires_at, s.absolute_expires_at FROM evechain_account_sessions s " +
    "JOIN evechain_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>? AND s.absolute_expires_at>? LIMIT 1"
  ).bind(tokenHash,now,now).first();
  if (!row) return null;
  const refreshDue = now - Number(row.last_seen_at || 0) >= SESSION_TOUCH_INTERVAL_MS ||
    Number(row.expires_at || 0) - now < SESSION_DURATION_MS / 2;
  if (refreshDue) {
    const nextExpiry = Math.min(now + SESSION_DURATION_MS, Number(row.absolute_expires_at));
    await db.prepare(
      "UPDATE evechain_account_sessions SET expires_at=?,last_seen_at=? WHERE token_hash=? AND absolute_expires_at>?"
    ).bind(nextExpiry,now,tokenHash,now).run();
  }
  return {id:row.id,email:row.email?.endsWith('@phone.evechain.invalid')?null:row.email,phoneE164:row.phone_e164||null,emailVerified:Boolean(row.email_verified_at),phoneVerified:Boolean(row.phone_verified_at),displayName:row.display_name,createdAt:row.created_at};
}
export async function getAccountFromRequest(db, request) {
  return getAccountFromToken(db,cookieToken(request));
}

export async function getAccountSessionFromRequest(db, request) {
  const token = cookieToken(request);
  const account = await getAccountFromToken(db, token);
  if (!account || !token) return { account: null, cookie: null };
  const tokenHash = await digestHex(token);
  const now = Date.now();
  const row = await db.prepare(
    "SELECT expires_at,absolute_expires_at FROM evechain_account_sessions WHERE token_hash=? AND expires_at>? AND absolute_expires_at>? LIMIT 1"
  ).bind(tokenHash, now, now).first();
  if (!row) return { account: null, cookie: null };
  const expiresAt = Math.min(Number(row.expires_at), Number(row.absolute_expires_at));
  const maxAge = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return {
    account,
    cookie: COOKIE_NAME + "=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + maxAge + secure
  };
}

async function issueSession(db, accountId, request) {
  const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await digestHex(token);
  const now = Date.now();
  await db.prepare(
    "INSERT INTO evechain_account_sessions (token_hash,account_id,created_at,expires_at,last_seen_at,absolute_expires_at) VALUES (?,?,?,?,?,?)"
  ).bind(tokenHash,accountId,now,now+SESSION_DURATION_MS,now,now+SESSION_ABSOLUTE_DURATION_MS).run();
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return COOKIE_NAME+"="+token+"; HttpOnly; SameSite=Strict; Path=/; Max-Age="+
    Math.floor(SESSION_DURATION_MS/1000)+secure;
}

export async function registerAccount(db, request, {email,displayName,password}) {
  requireSameOrigin(request);
  const normalizedEmail=String(email||"").trim().toLowerCase();
  const name=String(displayName||"").trim();
  const pass=String(password??"");
  if(normalizedEmail.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))
    throw Object.assign(new Error("Enter a valid email address."),{status:400});
  if(name.length<2 || name.length>80 || /[\r\n\0]/.test(name))
    throw Object.assign(new Error("Enter a display name between 2 and 80 characters."),{status:400});
  if(pass.length<15 || pass.length>128 || /[\0]/.test(pass))
    throw Object.assign(new Error("Use a password between 15 and 128 characters."),{status:400});
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const passwordHash=await derivePassword(pass,salt);
  const id=crypto.randomUUID();
  const now=Date.now();
  try {
    await db.prepare("INSERT INTO evechain_accounts (id,email,display_name,password_salt,password_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(id,normalizedEmail,name,toBase64(salt),toBase64(passwordHash),now,now).run();
  } catch(error) {
    if(/unique|constraint/i.test(error.message||""))
      throw Object.assign(new Error("An account for this email already exists. Sign in with its password or use the Google/GitHub provider linked to it."),{status:409});
    throw error;
  }
  return {
    account:{id,email:normalizedEmail,displayName:name,createdAt:now,emailVerified:false,phoneVerified:false,phoneE164:null},
    cookie:await issueSession(db,id,request)
  };
}

export async function loginAccount(db, request, {email,password}) {
  requireSameOrigin(request);
  const normalizedEmail=String(email||"").trim().toLowerCase();
  const pass=String(password??"");
  if(!normalizedEmail || normalizedEmail.length>254 || pass.length>128)
    throw Object.assign(new Error("Email or password is incorrect."),{status:401});
  const row=await db.prepare("SELECT id,email,display_name,password_salt,password_hash,created_at,email_verified_at FROM evechain_accounts WHERE email=? LIMIT 1")
    .bind(normalizedEmail).first();
  if(!row) throw Object.assign(new Error("Email or password is incorrect."),{status:401});
  let valid=false;
  try { valid=constantTimeEqual(await derivePassword(pass,fromBase64(row.password_salt)),fromBase64(row.password_hash)); } catch {}
  if(!valid) throw Object.assign(new Error("Email or password is incorrect."),{status:401});
  return {
    account:{id:row.id,email:row.email,displayName:row.display_name,createdAt:row.created_at,emailVerified:Boolean(row.email_verified_at),phoneVerified:false,phoneE164:null},
    cookie:await issueSession(db,row.id,request)
  };
}

export async function issueAccountSession(db, accountId, request) {
  return issueSession(db,accountId,request);
}

export async function destroyAccountSession(db, request) {
  requireSameOrigin(request);
  const token=cookieToken(request);
  if(token && db) {
    const tokenHash=await digestHex(token);
    await db.prepare("DELETE FROM evechain_account_sessions WHERE token_hash=?").bind(tokenHash).run();
  }
  const secure=new URL(request.url).protocol==="https:" ? "; Secure" : "";
  return COOKIE_NAME+"=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"+secure;
}
export function setAccountCookie(response,cookie) {
  response.headers.set("Set-Cookie",cookie);
  return response;
}
