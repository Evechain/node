import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'evechain_node_session';
const SESSION_MS = 12 * 60 * 60 * 1000;

export async function createAuth(dataDir, { secureCookies = false } = {}) {
  const adminPath = path.join(dataDir, 'admin.json');
  let admin;
  try { admin = JSON.parse(await fs.readFile(adminPath, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Admin password is not configured. Run npm run setup-admin first.');
    throw error;
  }
  const sessions = new Map();
  const attempts = new Map();

  function cookieHeader(token) {
    const secure = secureCookies ? '; Secure' : '';
    return COOKIE + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
      Math.floor(SESSION_MS / 1000) + secure;
  }

  function getSession(request) {
    const header = request.headers.cookie || '';
    const part = header.split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '='));
    if (!part) return null;
    const token = part.slice(COOKIE.length + 1);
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
    if (parsed.host.toLowerCase() !== host.toLowerCase() ||
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
      throw new Error('Cross-origin requests are not permitted.');
    }
  }

  async function login(request, response, password) {
    const ip = request.socket.remoteAddress || 'unknown';
    const current = attempts.get(ip) || { count: 0, resetAt: Date.now() + 60000 };
    if (current.resetAt < Date.now()) {
      current.count = 0;
      current.resetAt = Date.now() + 60000;
    }
    current.count += 1;
    attempts.set(ip, current);
    if (current.count > 10) throw new Error('Too many login attempts. Wait one minute and try again.');
    const candidate = Buffer.from(await scrypt(String(password), Buffer.from(admin.salt, 'base64'), 64));
    const expected = Buffer.from(admin.hash, 'base64');
    if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
      throw new Error('Incorrect admin password.');
    }
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, Date.now() + SESSION_MS);
    response.setHeader('Set-Cookie', cookieHeader(token));
    attempts.delete(ip);
  }

  function logout(response, request) {
    const token = getSession(request);
    if (token) sessions.delete(token);
    response.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' +
      (secureCookies ? '; Secure' : ''));
  }

  return {
    async login(request, response, password) {
      requireSameOrigin(request);
      return login(request, response, password);
    },
    logout(response, request) {
      requireSameOrigin(request);
      logout(response, request);
    },
    authenticated(request) {
      return Boolean(getSession(request));
    },
    requireSameOrigin
  };
}
