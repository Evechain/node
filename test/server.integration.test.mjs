import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const linuxOnly = process.platform === 'linux';

async function unusedPort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const address = listener.address();
      listener.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}

async function waitForServer(child, baseUrl) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error('Node Console exited before becoming ready (code ' + child.exitCode + ').');
    }
    try {
      const response = await fetch(baseUrl + '/api/healthz', { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {
      // The listener may not have been installed yet.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Node Console did not become ready within 10 seconds.');
}

test('Linux server supports first-admin setup, login, authenticated API and logout', {
  skip: !linuxOnly,
  timeout: 30000
}, async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'evechain-node-console-integration-'));
  const port = await unusedPort();
  const baseUrl = 'http://127.0.0.1:' + port;
  const setupToken = 'first-run-integration-token-' + 'x'.repeat(40);
  const password = 'integration-test-admin-password-long-enough';
  const child = spawn(process.execPath, [path.join(root, 'server.mjs')], {
    cwd: root,
    env: {
      ...process.env,
      EVECHAIN_NODE_DATA_DIR: dataDir,
      EVECHAIN_NODE_DASHBOARD_HOST: '127.0.0.1',
      EVECHAIN_NODE_DASHBOARD_PORT: String(port),
      EVECHAIN_NODE_SETUP_TOKEN: setupToken,
      EVECHAIN_NODE_ALLOWED_ORIGINS: 'https://portal.evechain.org,http://localhost:5173'
    },
    stdio: 'ignore'
  });

  try {
    await waitForServer(child, baseUrl);

    const healthResponse = await fetch(baseUrl + '/api/healthz');
    assert.equal(healthResponse.status, 200);
    const health = await healthResponse.json();
    assert.equal(health.service, 'evechain-node-agent');
    assert.equal(health.apiVersion, 1);
    assert.ok(health.capabilities.includes('remote-portal'));

    const initialStatusResponse = await fetch(baseUrl + '/api/session');
    assert.equal(initialStatusResponse.status, 200);
    const initialStatus = await initialStatusResponse.json();
    assert.equal(initialStatus.authenticated, false);
    assert.equal(initialStatus.adminConfigured, false);
    assert.equal(initialStatus.setupEnabled, true);

    const setupResponse = await fetch(baseUrl + '/api/setup', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: baseUrl
      },
      body: JSON.stringify({ token: setupToken, password })
    });
    assert.equal(setupResponse.status, 201);
    const setupPayload = await setupResponse.json();
    assert.equal(typeof setupPayload.sessionToken, 'string');
    assert.ok(setupPayload.sessionToken.length >= 40);
    const sessionCookie = setupResponse.headers.get('set-cookie');
    assert.match(sessionCookie, /HttpOnly/);
    assert.match(sessionCookie, /SameSite=Strict/);

    const createdStatusResponse = await fetch(baseUrl + '/api/session', {
      headers: { cookie: sessionCookie.split(';')[0] }
    });
    const createdStatus = await createdStatusResponse.json();
    assert.equal(createdStatus.authenticated, true);
    assert.equal(createdStatus.adminConfigured, true);
    assert.equal(createdStatus.setupEnabled, false);

    const protectedBootstrap = await fetch(baseUrl + '/api/bootstrap');
    assert.equal(protectedBootstrap.status, 401);

    const authenticatedBootstrap = await fetch(baseUrl + '/api/bootstrap', {
      headers: { cookie: sessionCookie.split(';')[0] }
    });
    assert.equal(authenticatedBootstrap.status, 200);
    const bootstrap = await authenticatedBootstrap.json();
    assert.equal(bootstrap.core.ready, false);
    assert.equal(bootstrap.network.ready, false);

    const logoutResponse = await fetch(baseUrl + '/api/session', {
      method: 'DELETE',
      headers: {
        'content-type': 'application/json',
        origin: baseUrl,
        cookie: sessionCookie.split(';')[0]
      },
      body: '{}'
    });
    assert.equal(logoutResponse.status, 200);

    const afterLogout = await fetch(baseUrl + '/api/session', {
      headers: { cookie: sessionCookie.split(';')[0] }
    });
    assert.equal((await afterLogout.json()).authenticated, false);

    const remotePreflight = await fetch(baseUrl + '/api/session', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://portal.evechain.org',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type'
      }
    });
    assert.equal(remotePreflight.status, 204);
    assert.equal(remotePreflight.headers.get('access-control-allow-origin'), 'https://portal.evechain.org');
    assert.match(remotePreflight.headers.get('access-control-allow-headers'), /Authorization/i);

    const localDevelopmentPreflight = await fetch(baseUrl + '/api/session', {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type'
      }
    });
    assert.equal(localDevelopmentPreflight.status, 204);
    assert.equal(localDevelopmentPreflight.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const remoteLogin = await fetch(baseUrl + '/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://portal.evechain.org' },
      body: JSON.stringify({ password })
    });
    assert.equal(remoteLogin.status, 200);
    assert.equal(remoteLogin.headers.get('access-control-allow-origin'), 'https://portal.evechain.org');
    const remoteSession = await remoteLogin.json();
    assert.equal(typeof remoteSession.sessionToken, 'string');

    const remoteBootstrap = await fetch(baseUrl + '/api/bootstrap', {
      headers: {
        origin: 'https://portal.evechain.org',
        authorization: 'Bearer ' + remoteSession.sessionToken
      }
    });
    assert.equal(remoteBootstrap.status, 200);

    const rejectedOrigin = await fetch(baseUrl + '/api/session', {
      headers: { origin: 'https://untrusted.example' }
    });
    assert.equal(rejectedOrigin.status, 403);

    const record = JSON.parse(await fs.readFile(path.join(dataDir, 'admin.json'), 'utf8'));
    assert.equal(record.algorithm, 'scrypt');
    assert.equal(record.password, undefined);
  } finally {
    if (child.exitCode === null) {
      const stopped = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await stopped;
    }
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
