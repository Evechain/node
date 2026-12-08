import { issueAccountSession, requireSameOrigin } from "./account-auth.mjs";

const encoder = new TextEncoder();
const TEN_MINUTES = 10 * 60 * 1000;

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

async function sendEmailCode(env, recipient, code) {
  if (String(env.ACCOUNT_EMAIL_VERIFICATION_ENABLED || "").toLowerCase() !== "true") {
    throw fail("Email-code verification is not enabled on this Cloudflare plan. Use Google, GitHub, or Telegram sign-in.", 503);
  }
  if (!env.EMAIL || typeof env.EMAIL.send !== "function") {
    throw fail("Cloudflare Email Sending is not connected to this Worker.", 503);
  }

  const from = String(env.ACCOUNT_VERIFICATION_FROM_EMAIL || "no-reply@mail.evechain.org").trim();
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(from)) {
    throw fail("The Evechain verification sender address is invalid.", 503);
  }

  const textBody = [
    "Your Evechain verification code is: " + code,
    "",
    "This code expires in 10 minutes. If you did not request it, ignore this email."
  ].join("\\n");
  const htmlBody = [
    '<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#172033">',
    '<p style="font-size:12px;font-weight:700;letter-spacing:.16em">EVECHAIN</p>',
    '<h1 style="font-size:24px">Verify your email</h1>',
    '<p>Enter this verification code in Evechain Node Services:</p>',
    '<p style="font-size:30px;font-weight:700;letter-spacing:.3em;padding:16px 20px;background:#f1f5f9;border-radius:12px">' + code + '</p>',
    '<p style="font-size:13px;color:#64748b">This code expires in 10 minutes. If you did not request it, ignore this email.</p>',
    '</div>'
  ].join("");

  try {
    await env.EMAIL.send({
      from: { email: from, name: "Evechain" },
      to: recipient,
      subject: "Your Evechain verification code",
      text: textBody,
      html: htmlBody
    });
  } catch (error) {
    const codeName = String(error?.code || "");
    const message = String(error?.message || "");
    if (/E_RECIPIENT_PLAN_RESTRICTED|RECIPIENT_NOT_ALLOWED|verified destination|recipient.*not allowed/i.test(codeName + " " + message)) {
      throw fail("This Cloudflare plan can send only to verified destination addresses. Use Google or GitHub sign-in, use Telegram phone verification, or enable Workers Paid for email codes to all users.", 503);
    }
    throw fail("Cloudflare could not send the verification email. Check the Email Sending domain and Worker email binding.", 503);
  }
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

export async function beginEmailVerification(db, request, env, input) {
  requireSameOrigin(request);
  const email = normalizeEmail(input.email);
  const name = safeDisplayName(input.displayName, email.split("@")[0]);
  const challenge = await createVerification(db, {kind:"email", destination:email, provider:"gmail", displayName:name, env});
  try {
    await sendEmailCode(env, email, challenge.code);
  } catch (error) {
    await db.prepare("DELETE FROM evechain_verifications WHERE id=?").bind(challenge.id).run();
    throw error;
  }
  return {challengeId:challenge.id, expiresInSeconds:challenge.expiresInSeconds, sentTo:email};
}

export async function beginTelegramPhoneVerification(db, request, env, input) {
  requireSameOrigin(request);
  const phone = normalizePhone(input.phone);
  const username = String(env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "");
  if (!env.TELEGRAM_BOT_TOKEN || !/^[A-Za-z0-9_]{5,32}$/.test(username))
    throw fail("Telegram verification has not been configured with a bot token and bot username.", 503);
  const linkToken = randomToken(32);
  const name = safeDisplayName(input.displayName, "Evechain member");
  const challenge = await createVerification(db, {
    kind:"phone", destination:phone, provider:"telegram", displayName:name, linkToken, env
  });
  return {
    challengeId:challenge.id,
    telegramUrl:"https://t.me/" + username + "?start=" + linkToken,
    expiresInSeconds:challenge.expiresInSeconds
  };
}

export async function handleTelegramWebhook(db, env, update) {
  const message = update && update.message;
  if (!message || message.chat?.type !== "private" || !message.from?.id) return {ok:true};
  const chatId = String(message.chat.id);
  const userId = String(message.from.id);
  const text = String(message.text || "");

  if (text.startsWith("/start ")) {
    const token = text.slice(7).trim();
    if (!/^[A-Za-z0-9_-]{35,60}$/.test(token)) {
      await telegramMessage(env, chatId, "Please start phone verification from the Evechain Node Services website.");
      return {ok:true};
    }
    const row = await db.prepare(
      "SELECT id FROM evechain_verifications WHERE link_token_hash=? AND kind='phone' AND state='awaiting_telegram' AND expires_at>? LIMIT 1"
    ).bind(await sha256(token), Date.now()).first();
    if (!row) {
      await telegramMessage(env, chatId, "This Evechain verification link is invalid or expired. Return to the website and request a new one.");
      return {ok:true};
    }
    await db.prepare("UPDATE evechain_verifications SET telegram_chat_id=?,telegram_user_id=?,state='awaiting_contact' WHERE id=? AND state='awaiting_telegram'")
      .bind(chatId, userId, row.id).run();
    await telegramMessage(env, chatId,
      "To verify your phone number with Evechain, tap the button below to share your own Telegram phone contact.",
      {keyboard:[[{text:"Share my phone number",request_contact:true}]], resize_keyboard:true, one_time_keyboard:true});
    return {ok:true};
  }

  if (message.contact) {
    const row = await db.prepare(
      "SELECT id,destination,display_name FROM evechain_verifications WHERE telegram_chat_id=? AND telegram_user_id=? AND kind='phone' AND state='awaiting_contact' AND expires_at>? ORDER BY created_at DESC LIMIT 1"
    ).bind(chatId, userId, Date.now()).first();
    if (!row) return {ok:true};
    const ownContact = String(message.contact.user_id || "") === userId;
    const matchingPhone = normalizeTelegramPhone(message.contact.phone_number) === row.destination;
    if (!ownContact || !matchingPhone) {
      await db.prepare("UPDATE evechain_verifications SET state='failed' WHERE id=?").bind(row.id).run();
      await telegramMessage(env, chatId, "The shared contact did not match the number entered on Evechain. Return to the website and start again.", {remove_keyboard:true});
      return {ok:true};
    }
    const code = makeCode();
    const salt = randomToken(16);
    const nextHash = await codeDigest(salt, code, env);
    const updated = await db.prepare(
      "UPDATE evechain_verifications SET code_salt=?,code_hash=?,state='awaiting_code',attempts=0 WHERE id=? AND state='awaiting_contact' AND expires_at>?"
    ).bind(salt, nextHash, row.id, Date.now()).run();
    if (updated.meta && updated.meta.changes === 0) return {ok:true};
    await telegramMessage(env, chatId,
      "Your Evechain verification code is " + code + ". Enter this six-digit code on the Evechain website. It expires in 10 minutes.",
      {remove_keyboard:true});
  }
  return {ok:true};
}

async function createPasswordlessAccount(db, {email, phone, displayName, verifiedAt}) {
  const now = Date.now();
  const id = crypto.randomUUID();
  const password = randomPasswordMaterial();
  const accountEmail = email || fakeEmailForPhone(phone);
  await db.prepare(
    "INSERT INTO evechain_accounts (id,email,display_name,password_salt,password_hash,created_at,updated_at,email_verified_at,phone_e164,phone_verified_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
  ).bind(id, accountEmail, displayName, password.salt, password.hash, now, now,
    email ? verifiedAt : null, phone || null, phone ? verifiedAt : null).run();
  return {
    id,
    email:email || null,
    phoneE164:phone || null,
    displayName,
    createdAt:now,
    emailVerified:Boolean(email),
    phoneVerified:Boolean(phone),
    phone_e164:phone || null,
    display_name:displayName,
    created_at:now,
    email_verified_at:email ? verifiedAt : null,
    phone_verified_at:phone ? verifiedAt : null
  };
}

async function issueForAccount(db, request, account) {
  return {account, cookie:await issueAccountSession(db, account.id, request)};
}

export async function completeContactVerification(db, request, env, input) {
  requireSameOrigin(request);
  const challengeId = String(input.challengeId || "");
  const code = String(input.code || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code))
    throw fail("Enter the six-digit verification code.");
  const row = await db.prepare(
    "SELECT * FROM evechain_verifications WHERE id=? AND state='awaiting_code' AND expires_at>? LIMIT 1"
  ).bind(challengeId, Date.now()).first();
  if (!row) throw fail("This verification code has expired or is no longer active. Start again.", 410);
  if (row.attempts >= 5) {
    await db.prepare("UPDATE evechain_verifications SET state='failed',code_salt='',code_hash='',link_token_hash=NULL WHERE id=?").bind(challengeId).run();
    throw fail("Too many incorrect codes. Start verification again.", 429);
  }
  const expected = await codeDigest(row.code_salt, code, env);
  if (!safeEqual(expected, row.code_hash)) {
    const nextAttempts = Number(row.attempts || 0) + 1;
    if (nextAttempts >= 5) {
      await db.prepare("UPDATE evechain_verifications SET attempts=?,state='failed',code_salt='',code_hash='' WHERE id=? AND state='awaiting_code'").bind(nextAttempts,challengeId).run();
      throw fail("Too many incorrect codes. Start verification again.", 429);
    }
    await db.prepare("UPDATE evechain_verifications SET attempts=? WHERE id=? AND state='awaiting_code'").bind(nextAttempts,challengeId).run();
    throw fail("That code is incorrect. Check the message and try again.", 401);
  }

  const now = Date.now();
  const verified = await db.prepare(
    "UPDATE evechain_verifications SET state='verified',verified_at=? WHERE id=? AND state='awaiting_code' AND expires_at>?"
  ).bind(now, challengeId, now).run();
  if (verified.meta && verified.meta.changes === 0) throw fail("This verification has already been used. Start again.", 409);

  let rowAccount;
  if (row.kind === "email") {
    rowAccount = await db.prepare(
      "SELECT id,email,display_name,created_at,phone_e164,phone_verified_at FROM evechain_accounts WHERE email=? LIMIT 1"
    ).bind(row.destination).first();
    if (rowAccount) {
      await db.prepare("UPDATE evechain_accounts SET email_verified_at=COALESCE(email_verified_at,?),updated_at=? WHERE id=?")
        .bind(now, now, rowAccount.id).run();
    } else {
      rowAccount = await createPasswordlessAccount(db, {
        email:row.destination, displayName:row.display_name, verifiedAt:now
      });
    }
  } else if (row.kind === "phone") {
    rowAccount = await db.prepare(
      "SELECT id,email,display_name,created_at,email_verified_at FROM evechain_accounts WHERE phone_e164=? LIMIT 1"
    ).bind(row.destination).first();
    if (rowAccount) {
      await db.prepare("UPDATE evechain_accounts SET phone_verified_at=COALESCE(phone_verified_at,?),updated_at=? WHERE id=?")
        .bind(now, now, rowAccount.id).run();
    } else {
      rowAccount = await createPasswordlessAccount(db, {
        phone:row.destination, displayName:row.display_name, verifiedAt:now
      });
    }
  } else {
    throw fail("Unsupported verification method.", 400);
  }

  await db.prepare("UPDATE evechain_verifications SET state='completed',code_salt='',code_hash='',link_token_hash=NULL WHERE id=? AND state='verified'").bind(challengeId).run();
  const account = {
    id:rowAccount.id,
    email:rowAccount.email && !rowAccount.email.endsWith("@phone.evechain.invalid") ? rowAccount.email : null,
    phoneE164:rowAccount.phone_e164 || (row.kind === "phone" ? row.destination : null),
    displayName:rowAccount.display_name,
    createdAt:rowAccount.created_at,
    emailVerified:Boolean(rowAccount.email_verified_at || row.kind === "email"),
    phoneVerified:Boolean(rowAccount.phone_verified_at || row.kind === "phone")
  };
  return issueForAccount(db, request, account);
}

async function oauthIdentityFromGitHub(env, code, verifier, redirectUri) {
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method:"POST",
    headers:{accept:"application/json","content-type":"application/json"},
    body:JSON.stringify({
      client_id:env.GITHUB_OAUTH_CLIENT_ID,
      client_secret:env.GITHUB_OAUTH_CLIENT_SECRET,
      code,
      redirect_uri:redirectUri,
      code_verifier:verifier
    })
  });
  const token = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !token.access_token) throw fail("GitHub could not complete sign-in. Start again.", 502);
  const headers = {
    authorization:"Bearer " + token.access_token,
    accept:"application/vnd.github+json",
    "x-github-api-version":"2022-11-28"
  };
  const [profileResponse, emailsResponse] = await Promise.all([
    fetch("https://api.github.com/user", {headers}),
    fetch("https://api.github.com/user/emails", {headers})
  ]);
  if (!profileResponse.ok || !emailsResponse.ok) throw fail("GitHub did not return your account details.", 502);
  const profile = await profileResponse.json();
  const emails = await emailsResponse.json();
  const verifiedEmail = emails.find(item => item.primary && item.verified) || emails.find(item => item.verified);
  if (!verifiedEmail?.email) throw fail("Your GitHub account needs at least one verified email address before you can use it to sign in.", 400);
  return {
    provider:"github",
    subject:String(profile.id),
    email:normalizeEmail(verifiedEmail.email),
    name:safeDisplayName(profile.name || profile.login, "GitHub member")
  };
}

async function oauthIdentityFromGoogle(env, code, verifier, redirectUri) {
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method:"POST",
    headers:{"content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({
      client_id:env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret:env.GOOGLE_OAUTH_CLIENT_SECRET,
      code,
      redirect_uri:redirectUri,
      grant_type:"authorization_code",
      code_verifier:verifier
    })
  });
  const token = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !token.access_token) throw fail("Google could not complete sign-in. Start again.", 502);
  const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers:{authorization:"Bearer " + token.access_token}
  });
  const profile = await response.json().catch(() => ({}));
  if (!response.ok || !profile.sub || profile.email_verified !== true || !profile.email)
    throw fail("Google did not provide a verified email address.", 400);
  return {
    provider:"google",
    subject:String(profile.sub),
    email:normalizeEmail(profile.email),
    name:safeDisplayName(profile.name, "Google member")
  };
}

export async function beginOAuth(db, request, env, provider) {
  if (provider !== "github" && provider !== "google") throw fail("Unsupported sign-in provider.", 404);
  const github = provider === "github";
  const clientId = github ? env.GITHUB_OAUTH_CLIENT_ID : env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = github ? env.GITHUB_OAUTH_CLIENT_SECRET : env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw fail(provider + " sign-in is not configured yet.", 503);

  const state = randomToken();
  const verifier = randomToken(48);
  const challenge = base64url(await crypto.subtle.digest("SHA-256", encoder.encode(verifier)));
  const now = Date.now();
  await db.prepare("DELETE FROM evechain_oauth_states WHERE expires_at<=?").bind(now).run();
  await db.prepare(
    "INSERT INTO evechain_oauth_states (state_hash,provider,code_verifier,created_at,expires_at) VALUES (?,?,?,?,?)"
  ).bind(await sha256(state), provider, verifier, now, now + TEN_MINUTES).run();

  const redirectUri = callbackBase(request, env) + "/api/account/oauth/" + provider + "/callback";
  const authorization = new URL(github
    ? "https://github.com/login/oauth/authorize"
    : "https://accounts.google.com/o/oauth2/v2/auth");
  authorization.searchParams.set("client_id", clientId);
  authorization.searchParams.set("redirect_uri", redirectUri);
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("code_challenge", challenge);
  authorization.searchParams.set("code_challenge_method", "S256");
  if (github) {
    authorization.searchParams.set("scope", "read:user user:email");
  } else {
    authorization.searchParams.set("scope", "openid email profile");
    authorization.searchParams.set("prompt", "select_account");
  }
  return {url:authorization.toString(), cookie:setOAuthCookie(request, provider, state)};
}

async function connectOAuthIdentity(db, request, identity) {
  const linked = await db.prepare(
    "SELECT a.id,a.email,a.display_name,a.created_at,a.phone_e164,a.email_verified_at,a.phone_verified_at FROM evechain_account_identities i JOIN evechain_accounts a ON a.id=i.account_id WHERE i.provider=? AND i.provider_subject=? LIMIT 1"
  ).bind(identity.provider, identity.subject).first();
  let accountRow = linked;
  if (!accountRow) {
    accountRow = await db.prepare(
      "SELECT id,email,display_name,created_at,phone_e164,email_verified_at,phone_verified_at FROM evechain_accounts WHERE email=? LIMIT 1"
    ).bind(identity.email).first();
    if (accountRow) {
      const verifiedAt = Date.now();
      if (!accountRow.email_verified_at) {
        const replacementPassword = randomPasswordMaterial();
        await db.prepare("UPDATE evechain_accounts SET email_verified_at=?,display_name=?,password_salt=?,password_hash=?,updated_at=? WHERE id=?")
          .bind(verifiedAt, identity.name, replacementPassword.salt, replacementPassword.hash, verifiedAt, accountRow.id).run();
        await db.prepare("DELETE FROM evechain_account_sessions WHERE account_id=?").bind(accountRow.id).run();
      } else {
        await db.prepare("UPDATE evechain_accounts SET email_verified_at=COALESCE(email_verified_at,?),updated_at=? WHERE id=?")
          .bind(verifiedAt, verifiedAt, accountRow.id).run();
      }
    } else {
      const created = await createPasswordlessAccount(db, {
        email:identity.email,
        displayName:identity.name,
        verifiedAt:Date.now()
      });
      accountRow = {
        id:created.id,
        email:created.email,
        display_name:created.displayName,
        created_at:created.createdAt,
        phone_e164:null,
        email_verified_at:Date.now(),
        phone_verified_at:null
      };
    }
    await db.prepare(
      "INSERT INTO evechain_account_identities (id,account_id,provider,provider_subject,provider_email,created_at) VALUES (?,?,?,?,?,?)"
    ).bind(crypto.randomUUID(), accountRow.id, identity.provider, identity.subject, identity.email, Date.now()).run();
  }
  const account = {
    id:accountRow.id,
    email:accountRow.email && !accountRow.email.endsWith("@phone.evechain.invalid") ? accountRow.email : null,
    phoneE164:accountRow.phone_e164 || null,
    displayName:accountRow.display_name,
    createdAt:accountRow.created_at,
    emailVerified:true,
    phoneVerified:Boolean(accountRow.phone_verified_at)
  };
  return issueForAccount(db, request, account);
}

export async function finishOAuth(db, request, env, provider) {
  const url = new URL(request.url);
  if (url.searchParams.get("error")) throw fail("Sign-in was cancelled or denied. You can try another method.", 400);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const browserState = getCookie(request, oauthCookieName(provider));
  if (!state || !code || !safeEqual(state, browserState)) throw fail("The sign-in state is invalid or expired. Start again.", 403);
  const stateHash = await sha256(state);
  const saved = await db.prepare(
    "SELECT code_verifier FROM evechain_oauth_states WHERE state_hash=? AND provider=? AND expires_at>? LIMIT 1"
  ).bind(stateHash, provider, Date.now()).first();
  if (!saved) throw fail("The sign-in request has expired. Start again.", 403);
  await db.prepare("DELETE FROM evechain_oauth_states WHERE state_hash=?").bind(stateHash).run();
  const redirectUri = callbackBase(request, env) + "/api/account/oauth/" + provider + "/callback";
  const identity = provider === "github"
    ? await oauthIdentityFromGitHub(env, code, saved.code_verifier, redirectUri)
    : await oauthIdentityFromGoogle(env, code, saved.code_verifier, redirectUri);
  const session = await connectOAuthIdentity(db, request, identity);
  return {...session, clearCookie:setOAuthCookie(request, provider, "", true)};
}

export async function verifyTelegramWebhookSecret(request, env) {
  const expected = String(env.TELEGRAM_WEBHOOK_SECRET || "");
  const received = request.headers.get("x-telegram-bot-api-secret-token") || "";
  return Boolean(expected && safeEqual(expected, received));
}

export async function setTelegramWebhook(env, appUrl) {
  const url = new URL("/api/account/telegram/webhook", appUrl).toString();
  return telegramCall(env, "setWebhook", {
    url,
    secret_token:env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates:["message"],
    drop_pending_updates:true
  });
}
