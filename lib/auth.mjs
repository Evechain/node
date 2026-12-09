import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'evechain_node_session';
const SESSION_MS = 12 * 60 * 60 * 1000;
const MIN_SETUP_TOKEN_LENGTH = 32;
const MIN_PASSWORD_LENGTH = 20;

function usableSetupToken(value) {
  return typeof value === 'string' &&
    value.length >= MIN_SETUP_TOKEN_LENGTH &&
    !/change[_ -]?me|replace[_ -]?this|example/i.test(value);
}

export async function createAuth(dataDir, { secureCookies = false, allowedOrigins = [], sameOriginOrigin = null } = {}) {
  const trustedOrigins = new Set(allowedOrigins);
  const adminPath = path.join(dataDir, 'admin.json');
  let setupToken = process.env.EVECHAIN_NODE_SETUP_TOKEN || '';
  const recoveryToken = process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN || '';
  const recoveryMarkerPath = path.join(dataDir, 'admin-recovery-used.json');
  let recoveryBusy = false;
  let admin = null;

  try {
    admin = JSON.parse(await fs.readFile(adminPath, 'utf8'));
    if (!admin || admin.algorithm !== 'scrypt' ||
        typeof admin.salt !== 'string' || typeof admin.hash !== 'string') {
      throw new Error('The stored administrator record is invalid.');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const sessions = new Map();
  const attempts = new Map();

  function cookieHeader(token) {
    const secure = secureCookies ? '; Secure' : '';
    return COOKIE + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
      Math.floor(SESSION_MS / 1000) + secure;
  }

  function requestToken(request) {
    const authorization = request.headers.authorization || '';
    const match = authorization.match(/^Bearer ([A-Za-z0-9_-]{40,})$/);
    if (match) return match[1];
    const header = request.headers.cookie || '';
    const part = header.split(';').map(value => value.trim()).find(value => value.startsWith(COOKIE + '='));
    if (!part) return null;
    return part.slice(COOKIE.length + 1);
  }

  function getSession(request) {
    const token = requestToken(request);
    if (!token) return null;
    const expires = sessions.get(token);
    if (!expires || expires < Date.now()) {
      sessions.delete(token);
      return null;
    }
    return token;
  }

  function requireSameOrigin(request) {
    const origin = request.headers.origin;
    const host = request.headers.host;
    if (!origin || !host) throw new Error('Request origin is missing.');
    let parsed;
    try { parsed = new URL(origin); } catch { throw new Error('Request origin is invalid.'); }
    const sameOrigin = sameOriginOrigin
      ? parsed.origin === sameOriginOrigin
      : parsed.host.toLowerCase() === host.toLowerCase();
    const trustedRemoteOrigin = trustedOrigins.has(parsed.origin);
    if ((!sameOrigin && !trustedRemoteOrigin) ||
        parsed.origin !== origin ||
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
      throw new Error('Cross-origin requests are not permitted.');
    }
  }

  function enforceRateLimit(request, scope, maximum = 10) {
    const ip = request.socket.remoteAddress || 'unknown';
    const key = scope + ':' + ip;
    const now = Date.now();
    const current = attempts.get(key) || { count: 0, resetAt: now + 60000 };
    if (current.resetAt < now) {
      current.count = 0;
      current.resetAt = now + 60000;
    }
    current.count += 1;
    attempts.set(key, current);
    if (attempts.size > 1000) {
      for (const [entry, record] of attempts) {
        if (record.resetAt < now) attempts.delete(entry);
      }
      while (attempts.size > 2000) attempts.delete(attempts.keys().next().value);
    }
    if (current.count > maximum) throw new Error('Too many attempts. Wait one minute and try again.');
    return key;
  }

  function createSession(response) {
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, Date.now() + SESSION_MS);
    response.setHeader('Set-Cookie', cookieHeader(token));
    return token;
  }

  async function login(request, response, password) {
    requireSameOrigin(request);
    if (!admin) throw new Error('Administrator setup is required before sign in.');
    const attemptKey = enforceRateLimit(request, 'login');
    const candidate = Buffer.from(await scrypt(String(password ?? ''), Buffer.from(admin.salt, 'base64'), 64));
    const expected = Buffer.from(admin.hash, 'base64');
    if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
      throw new Error('Incorrect admin password.');
    }
    attempts.delete(attemptKey);
    return createSession(response);
  }

  async function setup(request, response, credentials = {}) {
    requireSameOrigin(request);
    if (admin) throw new Error('An administrator is already configured. Sign in instead.');
    if (!usableSetupToken(setupToken)) {
      throw new Error('First-run setup is disabled. The server operator must configure EVECHAIN_NODE_SETUP_TOKEN.');
    }
    const attemptKey = enforceRateLimit(request, 'setup', 5);
    const suppliedToken = Buffer.from(String(credentials.token ?? ''), 'utf8');
    const expectedToken = Buffer.from(setupToken, 'utf8');
    if (suppliedToken.length !== expectedToken.length ||
        !crypto.timingSafeEqual(suppliedToken, expectedToken)) {
      throw new Error('The one-time setup token is incorrect.');
    }

    const password = String(credentials.password ?? '');
    if (password.length < MIN_PASSWORD_LENGTH || password.length > 512 || /[\r\n\0]/.test(password)) {
      throw new Error('Choose an administrator password of at least 20 characters. Newlines and null bytes are not allowed.');
    }

    const salt = crypto.randomBytes(32);
    const hash = await scrypt(password, salt, 64);
    const record = {
      version: 1,
      algorithm: 'scrypt',
      salt: salt.toString('base64'),
      hash: Buffer.from(hash).toString('base64'),
      createdAt: new Date().toISOString()
    };

    let handle;
    try {
      handle = await fs.open(adminPath, 'wx', 0o600);
      await handle.writeFile(JSON.stringify(record, null, 2) + '\n');
      await handle.sync();
    } catch (error) {
      if (error.code === 'EEXIST') {
        throw new Error('Administrator setup has already been completed in another session. Refresh the page and sign in.');
      }
      throw error;
    } finally {
      await handle?.close();
    }

    await fs.chmod(adminPath, 0o600);
    admin = record;
    setupToken = '';
    delete process.env.EVECHAIN_NODE_SETUP_TOKEN;
    attempts.delete(attemptKey);
    return createSession(response);
  }

  async function recover(request, response, credentials = {}) {
    requireSameOrigin(request);
    if (!admin) throw new Error('No administrator exists yet. Use first-run setup instead.');
    if (!usableSetupToken(recoveryToken)) {
      throw new Error('Administrator recovery is disabled. The server operator must issue EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN.');
    }
    if (recoveryBusy) throw new Error('An administrator recovery is already in progress.');
    const attemptKey = enforceRateLimit(request, 'recovery', 3);
    const suppliedToken = Buffer.from(String(credentials.token ?? ''), 'utf8');
    const expectedToken = Buffer.from(recoveryToken, 'utf8');
    if (suppliedToken.length !== expectedToken.length ||
        !crypto.timingSafeEqual(suppliedToken, expectedToken)) {
      throw new Error('The one-time recovery token is incorrect.');
    }

    const password = String(credentials.password ?? '');
    if (password.length < MIN_PASSWORD_LENGTH || password.length > 512 || /[\r\n\0]/.test(password)) {
      throw new Error('Choose an administrator password of at least 20 characters. Newlines and null bytes are not allowed.');
    }

    const tokenHash = crypto.createHash('sha256').update(suppliedToken).digest('hex');
    recoveryBusy = true;
    try {
      try {
        const used = JSON.parse(await fs.readFile(recoveryMarkerPath, 'utf8'));
        if (used.tokenHash === tokenHash) {
          throw new Error('This recovery token has already been used. Ask the server operator to issue a new one.');
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }

      const salt = crypto.randomBytes(32);
      const hash = await scrypt(password, salt, 64);
      const record = {
        version: 1,
        algorithm: 'scrypt',
        salt: salt.toString('base64'),
        hash: Buffer.from(hash).toString('base64'),
        createdAt: new Date().toISOString()
      };
      const temporary = adminPath + '.recovery.tmp';
      const markerTemporary = recoveryMarkerPath + '.tmp';
      await fs.writeFile(markerTemporary, JSON.stringify({
        tokenHash,
        usedAt: new Date().toISOString()
      }) + '\n', { mode: 0o600 });
      await fs.chmod(markerTemporary, 0o600);
      await fs.rename(markerTemporary, recoveryMarkerPath);
      await fs.writeFile(temporary, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
      await fs.rename(temporary, adminPath);
      await fs.chmod(adminPath, 0o600);
      admin = record;
      attempts.delete(attemptKey);
      sessions.clear();
      return createSession(response);
    } finally {
      recoveryBusy = false;
    }
  }

  function logout(response, request) {
    requireSameOrigin(request);
    const token = requestToken(request);
    if (token) sessions.delete(token);
    response.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' +
      (secureCookies ? '; Secure' : ''));
  }

  return {
    login,
    setup,
    recover,
    logout,
    authenticated(request) {
      return Boolean(getSession(request));
    },
    status(request) {
      return {
        authenticated: Boolean(getSession(request)),
        adminConfigured: Boolean(admin),
        setupEnabled: !admin && usableSetupToken(setupToken),
        recoveryEnabled: Boolean(admin && usableSetupToken(recoveryToken)),
        setupRequired: !admin
      };
    },
    requireSameOrigin
  };
}
