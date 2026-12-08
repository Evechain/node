import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeManager } from './lib/node-manager.mjs';
import { createAuth } from './lib/auth.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.join(root, 'web');
const dataDir = path.resolve(process.env.EVECHAIN_NODE_DATA_DIR || path.join(root, 'data'));
const bindHost = process.env.EVECHAIN_NODE_DASHBOARD_HOST || '127.0.0.1';
const port = Number(process.env.EVECHAIN_NODE_DASHBOARD_PORT || 8787);
const remoteAllowed = process.env.EVECHAIN_NODE_DASHBOARD_ALLOW_REMOTE === 'true';
const publicUrl = process.env.EVECHAIN_NODE_DASHBOARD_PUBLIC_URL || '';
let dashboardOrigin = null;
if (publicUrl) {
  let parsed;
  try { parsed = new URL(publicUrl); } catch { throw new Error('EVECHAIN_NODE_DASHBOARD_PUBLIC_URL must be a valid HTTPS origin.'); }
  if (parsed.protocol !== 'https:' || parsed.origin !== publicUrl || parsed.username || parsed.password) {
    throw new Error('EVECHAIN_NODE_DASHBOARD_PUBLIC_URL must be an exact HTTPS origin without a path or credentials.');
  }
  dashboardOrigin = parsed.origin;
}
const allowedOrigins = new Set((process.env.EVECHAIN_NODE_ALLOWED_ORIGINS || '')
  .split(',').map(value => value.trim()).filter(Boolean).map(value => {
    let parsed;
    try { parsed = new URL(value); } catch { throw new Error('EVECHAIN_NODE_ALLOWED_ORIGINS must contain comma-separated HTTPS origins.'); }
    const localHttpOrigin = parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if ((!localHttpOrigin && parsed.protocol !== 'https:') ||
        parsed.origin !== value || parsed.username || parsed.password) {
      throw new Error('EVECHAIN_NODE_ALLOWED_ORIGINS entries must be exact HTTPS origins; HTTP is allowed only for localhost development origins.');
    }
    return parsed.origin;
  }));
const isLoopback = bindHost === '127.0.0.1' || bindHost === '::1' || bindHost === 'localhost';

if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('EVECHAIN_NODE_DASHBOARD_PORT must be between 1024 and 65535.');
}
if (!isLoopback && (!remoteAllowed || !publicUrl.startsWith('https://'))) {
  throw new Error('Remote dashboard binding is disabled. Use loopback/SSH tunnel, or explicitly configure an HTTPS public URL and EVECHAIN_NODE_DASHBOARD_ALLOW_REMOTE=true.');
}

await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
const manager = new NodeManager({ dataDir });
await manager.initialize();
const secureCookies = process.env.EVECHAIN_NODE_DASHBOARD_COOKIE_SECURE === 'true' || publicUrl.startsWith('https://') || !isLoopback;
const auth = await createAuth(dataDir, { secureCookies: secureCookies || allowedOrigins.size > 0, allowedOrigins: [...allowedOrigins], sameOriginOrigin: dashboardOrigin });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request, maxBytes = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Request is too large.');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new Error('Request body must be valid JSON.'); }
}

async function serveStatic(urlPath, response) {
  const requested = urlPath === '/' ? '/index.html' : urlPath;
  const decoded = decodeURIComponent(requested);
  const file = path.resolve(webRoot, '.' + decoded);
  if (!file.startsWith(webRoot + path.sep)) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }
  let body;
  try { body = await fs.readFile(file); } catch {
    response.writeHead(404);
    response.end('Not found');
    return;
  }
  response.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': path.extname(file) === '.html' ? 'no-cache' : 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  });
  response.end(body);
}

function applyCors(request, response) {
  const origin = request.headers.origin;
  if (!origin) return true;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  const host = (request.headers.host || '').toLowerCase();
  const sameOrigin = dashboardOrigin
    ? parsed.origin === dashboardOrigin
    : parsed.host.toLowerCase() === host && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
  if (!sameOrigin && !allowedOrigins.has(parsed.origin)) return false;
  response.setHeader('Access-Control-Allow-Origin', parsed.origin);
  response.setHeader('Vary', 'Origin');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  response.setHeader('Access-Control-Max-Age', '600');
  return true;
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://' + (request.headers.host || 'localhost'));
  const route = url.pathname;
  if (route.startsWith('/api/') && !applyCors(request, response)) {
    return sendJson(response, 403, { error: 'This portal origin is not allowed by the node operator. Add it to EVECHAIN_NODE_ALLOWED_ORIGINS.' });
  }
  if (route.startsWith('/api/') && request.method === 'OPTIONS') {
    response.writeHead(204, { 'Cache-Control': 'no-store' });
    return response.end();
  }
  if (route === '/api/healthz' && request.method === 'GET') {
    return sendJson(response, 200, { ok: true, service: 'evechain-node-agent', apiVersion: 1, capabilities: ['beta-full-node', 'remote-portal', 'bearer-session'] });
  }
  if (route === '/api/session' && request.method === 'GET') {
    return sendJson(response, 200, auth.status(request));
  }

  if (route === '/api/setup' && request.method === 'POST') {
    try {
      const body = await readJson(request, 16384);
      const sessionToken = await auth.setup(request, response, { token: body.token, password: body.password });
      return sendJson(response, 201, { authenticated: true, adminConfigured: true, sessionToken });
    } catch (error) {
      const status = /already configured|already been completed/i.test(error.message) ? 409 :
        /incorrect|too many|setup is disabled/i.test(error.message) ? 401 : 400;
      return sendJson(response, status, { error: error.message || 'Initial setup failed.' });
    }
  }

  if (route === '/api/recover' && request.method === 'POST') {
    try {
      const body = await readJson(request, 16384);
      const sessionToken = await auth.recover(request, response, { token: body.token, password: body.password });
      return sendJson(response, 200, { authenticated: true, adminConfigured: true, recovered: true, sessionToken });
    } catch (error) {
      const status = /already been used|already in progress/i.test(error.message) ? 409 :
        /incorrect|too many|recovery is disabled/i.test(error.message) ? 401 : 400;
      return sendJson(response, status, { error: error.message || 'Administrator recovery failed.' });
    }
  }

  try {
    if (route === '/api/session' && request.method === 'POST') {
      const body = await readJson(request, 16384);
      const sessionToken = await auth.login(request, response, body.password);
      return sendJson(response, 200, { authenticated: true, sessionToken });
    }
    if (route === '/api/session' && request.method === 'DELETE') {
      auth.logout(response, request);
      return sendJson(response, 200, { authenticated: false });
    }

    if (!route.startsWith('/api/')) return serveStatic(route, response);
    if (!auth.authenticated(request)) return sendJson(response, 401, { error: 'Authentication required.' });
    if (request.method !== 'GET') auth.requireSameOrigin(request);

    if (route === '/api/bootstrap' && request.method === 'GET') {
      const core = await manager.coreStatus();
      const [node, network] = await Promise.all([
        manager.getStatus(),
        manager.networkBootstrap(core)
      ]);
      return sendJson(response, 200, {
        core,
        network,
        nodeProvisioned: node.provisioned,
        controller: {
          host: bindHost,
          port,
          localOnly: isLoopback,
          publicUrl: isLoopback ? null : publicUrl
        }
      });
    }
    if (route === '/api/node' && request.method === 'GET') {
      return sendJson(response, 200, await manager.getStatus());
    }
    if (route === '/api/logs' && request.method === 'GET') {
      return sendJson(response, 200, { logs: await manager.getLogs() });
    }
    if (route === '/api/provider-metadata' && request.method === 'GET') {
      return sendJson(response, 200, await manager.getProviderMetadata());
    }
    if (route === '/api/preflight' && request.method === 'POST') {
      return sendJson(response, 200, await manager.preflight(await readJson(request)));
    }
    if (route === '/api/node' && request.method === 'POST') {
      return sendJson(response, 201, await manager.create(await readJson(request)));
    }
    if (route === '/api/node/action' && request.method === 'POST') {
      const body = await readJson(request, 16384);
      if (manager.locked) throw new Error('Another node operation is in progress.');
      manager.locked = true;
      try {
        let result;
        if (body.action === 'start') result = await manager.start();
        else if (body.action === 'stop') result = await manager.stop();
        else if (body.action === 'restart') result = await manager.restart();
        else throw new Error('Unsupported node action.');
        return sendJson(response, 200, result);
      } finally {
        manager.locked = false;
      }
    }
    if (route === '/api/node/manifest' && request.method === 'POST') {
      const body = await readJson(request, 3 * 1024 * 1024);
      if (manager.locked) throw new Error('Another node operation is in progress.');
      manager.locked = true;
      try {
        const result = await manager.installManifest(body.manifestJson);
        return sendJson(response, 200, result);
      } finally {
        manager.locked = false;
      }
    }
    return sendJson(response, 404, { error: 'API route not found.' });
  } catch (error) {
    const status = /Incorrect admin password|Administrator setup is required|too many attempts|too many attempts|Cross-origin|Request origin/i.test(error.message) ? 401 :
      /already configured|already been completed/i.test(error.message) ? 409 : 400;
    return sendJson(response, status, { error: error.message || 'Request failed.' });
  }
});

server.headersTimeout = 10000;
server.requestTimeout = 30000;
server.listen(port, bindHost, () => {
  console.log('Evechain Node Console listening on ' + bindHost + ':' + port);
  console.log('Operator dashboard is local-only by default.');
  console.log('Data directory: ' + dataDir);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
