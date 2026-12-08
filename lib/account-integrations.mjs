import { issueAccountSession, requireSameOrigin } from "./account-auth.mjs";

const encoder = new TextEncoder();
const TEN_MINUTES = 10 * 60 * 1000;
const FROM_EMAIL = "evechainofficial@gmail.com";

function fail(message, status=400) {
  return Object.assign(new Error(message), {status});
}
function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function randomToken(size=32) {
  return base64url(crypto.getRandomValues(new Uint8Array(size)));
}
async function sha256(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let index=0; index<left.length; index+=1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
function normalizeEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith(".invalid"))
    throw fail("Enter a valid email address.");
  return email;
}
function normalizePhone(value) {
  const phone = String(value || "").trim().replace(/[\s().-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(phone))
    throw fail("Enter the phone number in international format, for example +2348012345678.");
  return phone;
}
function normalizeTelegramPhone(value) {
  let phone = String(value || "").trim().replace(/[^\d+]/g, "");
  if (!phone.startsWith("+")) phone = "+" + phone;
  return phone;
}
function safeDisplayName(value, fallback) {
  const name = String(value || "").trim();
  return name.length >= 2 && name.length <= 80 && !/[\r\n\0]/.test(name) ? name : fallback;
}
function makeCode() {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
}
async function codeDigest(salt, code, env) {
  const pepper = String(env?.ACCOUNT_VERIFICATION_PEPPER || "");
  if (pepper.length < 32) throw fail("Account code verification is not configured. Add ACCOUNT_VERIFICATION_PEPPER to the Worker secrets.", 503);
  const key = await crypto.subtle.importKey("raw", encoder.encode(pepper), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(salt + ":" + code));
  return [...new Uint8Array(signature)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
}
function fakeEmailForPhone(phone) {
  return "phone-" + phone.replace(/\D/g, "") + "@phone.evechain.invalid";
}
function randomPasswordMaterial() {
  const encode = bytes => {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  };
  return {
    salt: encode(crypto.getRandomValues(new Uint8Array(16))),
    hash: encode(crypto.getRandomValues(new Uint8Array(32)))
  };
}
function callbackBase(request, env) {
  const configured = String(env.PUBLIC_APP_URL || "").trim();
  if (!configured) return new URL(request.url).origin;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
      throw new Error("invalid");
    return url.origin;
  } catch {
    throw fail("PUBLIC_APP_URL must be an HTTPS origin without a path.", 503);
  }
}
function oauthCookieName(provider) {
  return "evechain_oauth_" + provider + "_state";
}
function getCookie(request, name) {
  const part = (request.headers.get("cookie") || "").split(";").map(value => value.trim()).find(value => value.startsWith(name + "="));
  return part ? part.slice(name.length + 1) : null;
}
function secureSuffix(request) {
  return new URL(request.url).protocol === "https:" ? "; Secure" : "";
}
function setOAuthCookie(request, provider, state, clear=false) {
  return oauthCookieName(provider) + "=" + (clear ? "" : state) +
    "; HttpOnly; SameSite=Lax; Path=/api/account/oauth/" + provider + "/callback; Max-Age=" +
    (clear ? 0 : 600) + secureSuffix(request);
}
function utf8Base64Url(value) {
  return base64url(encoder.encode(value));
}

async function telegramCall(env, method, payload) {
  if (!env.TELEGRAM_BOT_TOKEN) throw fail("Telegram phone verification has not been configured.", 503);
  const response = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) throw fail("Telegram could not complete this request. Please try again later.", 502);
  return result.result;
}
async function telegramMessage(env, chatId, message, replyMarkup) {
  const payload = { chat_id: chatId, text: message };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return telegramCall(env, "sendMessage", payload);
}

async function gmailAccessToken(env) {
  if (!env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REFRESH_TOKEN)
    throw fail("Email verification is not configured. Add Gmail API credentials for evechainofficial@gmail.com.", 503);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID,
      client_secret: env.GMAIL_CLIENT_SECRET,
      refresh_token: env.GMAIL_REFRESH_TOKEN,
      grant_type: "refresh_token"
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw fail("The evechainofficial@gmail.com sender could not authorize with Gmail. Check the Gmail refresh token and gmail.send permission.", 503);
  return data.access_token;
}
async function sendEmailCode(env, recipient, code) {
  const token = await gmailAccessToken(env);
  const identityResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers:{authorization:"Bearer " + token}
  });
  const identity = await identityResponse.json().catch(() => ({}));
  if (!identityResponse.ok || identity.email_verified !== true || String(identity.email || "").toLowerCase() !== FROM_EMAIL)
    throw fail("The Gmail refresh token must belong to the verified evechainofficial@gmail.com account. No verification email was sent.", 403);
  const mime = [
    "From: Evechain <" + FROM_EMAIL + ">",
    "To: " + recipient,
    "Subject: Your Evechain verification code",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    "Your Evechain verification code is: " + code,
    "",
    "This code expires in 10 minutes. If you did not request it, ignore this email."
  ].join("\r\n");
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ raw: utf8Base64Url(mime) })
  });
  if (!response.ok) throw fail("Gmail could not send the verification message from evechainofficial@gmail.com. Check Gmail API access and the sender mailbox.", 502);
}

async function createVerification(db, {kind, destination, provider, displayName, linkToken, env}) {
  await db.prepare("DELETE FROM evechain_verifications WHERE expires_at<=?").bind(Date.now()).run();
  const recent = await db.prepare(
    "SELECT id FROM evechain_verifications WHERE kind=? AND destination=? AND created_at>? AND state NOT IN ('failed','completed') LIMIT 1"
  ).bind(kind, destination, Date.now() - 60 * 1000).first();
  if (recent) throw fail("A verification code was requested recently. Wait one minute before requesting another.", 429);
  const code = makeCode();
  const salt = randomToken(16);
  const now = Date.now();
  const id = crypto.randomUUID();
  await db.prepare(
    "INSERT INTO evechain_verifications (id,kind,destination,provider,display_name,code_salt,code_hash,link_token_hash,state,attempts,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,0,?,?)"
  ).bind(id, kind, destination, provider, displayName, salt, await codeDigest(salt, code, env),
    linkToken ? await sha256(linkToken) : null, kind === "email" ? "awaiting_code" : "awaiting_telegram",
    now, now + TEN_MINUTES).run();
  return {id, code, salt, expiresInSeconds: 600};
}