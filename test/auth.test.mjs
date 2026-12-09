import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createAuth } from '../lib/auth.mjs';

const scrypt = promisify(crypto.scrypt);

async function emptyFixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'evechain-auth-test-'));
  return { dir, password: 'test-only-password-long-enough' };
}

async function fixture() {
  const result = await emptyFixture();
  const salt = crypto.randomBytes(32);
  const hash = await scrypt(result.password, salt, 64);
  await fs.writeFile(path.join(result.dir, 'admin.json'), JSON.stringify({
    version: 1,
    algorithm: 'scrypt',
    salt: salt.toString('base64'),
    hash: Buffer.from(hash).toString('base64')
  }), { mode: 0o600 });
  return result;
}

function request(origin = 'http://127.0.0.1:8787') {
  return {
    headers: { origin, host: '127.0.0.1:8787', cookie: '' },
    socket: { remoteAddress: '127.0.0.1' }
  };
}

function response() {
  return { headers: {}, setHeader(name, value) { this.headers[name] = value; } };
}

test('auth issues an HttpOnly SameSite session cookie after valid login', async () => {
  const { dir, password } = await fixture();
  try {
    const auth = await createAuth(dir);
    const req = request();
    const res = response();
    await auth.login(req, res, password);
    assert.match(res.headers['Set-Cookie'], /HttpOnly/);
    assert.match(res.headers['Set-Cookie'], /SameSite=Strict/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('auth rejects cross-origin login attempts', async () => {
  const { dir, password } = await fixture();
  try {
    const auth = await createAuth(dir);
    await assert.rejects(
      () => auth.login(request('https://attacker.example'), response(), password),
      /Cross-origin/
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('auth requires the configured dashboard scheme when deployed behind HTTPS proxy', async () => {
  const { dir, password } = await fixture();
  try {
    const auth = await createAuth(dir, { sameOriginOrigin: 'https://node.operator.example' });
    const downgraded = {
      headers: { origin: 'http://node.operator.example', host: 'node.operator.example', cookie: '' },
      socket: { remoteAddress: '127.0.0.1' }
    };
    await assert.rejects(() => auth.login(downgraded, response(), password), /Cross-origin/);

    const trusted = {
      headers: { origin: 'https://node.operator.example', host: 'node.operator.example', cookie: '' },
      socket: { remoteAddress: '127.0.0.1' }
    };
    const token = await auth.login(trusted, response(), password);
    assert.equal(typeof token, 'string');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('auth supports revocable bearer sessions for separately hosted portals', async () => {
  const { dir, password } = await fixture();
  try {
    const auth = await createAuth(dir, { allowedOrigins: ['https://portal.evechain.org'] });
    const req = request('https://portal.evechain.org');
    const res = response();
    const token = await auth.login(req, res, password);
    assert.equal(typeof token, 'string');
    assert.equal(token.length >= 40, true);

    const remoteRequest = {
      headers: {
        origin: 'https://portal.evechain.org',
        host: 'node.operator.example',
        authorization: 'Bearer ' + token
      },
      socket: { remoteAddress: '192.0.2.10' }
    };
    assert.equal(auth.authenticated(remoteRequest), true);
    auth.logout(response(), remoteRequest);
    assert.equal(auth.authenticated(remoteRequest), false);

    await assert.rejects(
      () => auth.login(request('https://untrusted.example'), response(), password),
      /Cross-origin/
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('auth rejects an incorrect password', async () => {
  const { dir } = await fixture();
  try {
    const auth = await createAuth(dir);
    await assert.rejects(() => auth.login(request(), response(), 'incorrect-password'), /Incorrect admin password/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('first-run setup creates the administrator and signs in with a one-time token', async () => {
  const { dir, password } = await emptyFixture();
  const previous = process.env.EVECHAIN_NODE_SETUP_TOKEN;
  process.env.EVECHAIN_NODE_SETUP_TOKEN = 'a'.repeat(64);
  try {
    const auth = await createAuth(dir, { secureCookies: true });
    const req = request();
    const res = response();
    assert.equal(auth.status(req).setupEnabled, true);
    await auth.setup(req, res, { token: process.env.EVECHAIN_NODE_SETUP_TOKEN, password });
    assert.equal(process.env.EVECHAIN_NODE_SETUP_TOKEN, undefined,
      "the one-time setup token must be cleared from the Agent process without restarting it");
    assert.equal(auth.status(req).adminConfigured, true);
    assert.equal(auth.status(req).setupEnabled, false);
    assert.match(res.headers['Set-Cookie'], /; Secure/);
    req.headers.cookie = res.headers['Set-Cookie'].split(';')[0];
    assert.equal(auth.authenticated(req), true);
    await assert.rejects(
      () => auth.setup(request(), response(), {
        token: process.env.EVECHAIN_NODE_SETUP_TOKEN,
        password
      }),
      /already configured/
    );
  } finally {
    if (previous === undefined) delete process.env.EVECHAIN_NODE_SETUP_TOKEN;
    else process.env.EVECHAIN_NODE_SETUP_TOKEN = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('first-run setup is closed when the server has no configured setup token', async () => {
  const { dir } = await emptyFixture();
  const previous = process.env.EVECHAIN_NODE_SETUP_TOKEN;
  delete process.env.EVECHAIN_NODE_SETUP_TOKEN;
  try {
    const auth = await createAuth(dir);
    assert.equal(auth.status(request()).adminConfigured, false);
    assert.equal(auth.status(request()).setupEnabled, false);
    await assert.rejects(() => auth.setup(request(), response(), {
      token: 'x'.repeat(64),
      password: 'a sufficiently long administrator password'
    }), /setup is disabled/);
  } finally {
    if (previous === undefined) delete process.env.EVECHAIN_NODE_SETUP_TOKEN;
    else process.env.EVECHAIN_NODE_SETUP_TOKEN = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('first-run setup can only create a single administrator record', async () => {
  const { dir, password } = await emptyFixture();
  const previous = process.env.EVECHAIN_NODE_SETUP_TOKEN;
  process.env.EVECHAIN_NODE_SETUP_TOKEN = 'b'.repeat(64);
  try {
    const auth = await createAuth(dir);
    await auth.setup(request(), response(), {
      token: process.env.EVECHAIN_NODE_SETUP_TOKEN,
      password
    });
    const stored = JSON.parse(await fs.readFile(path.join(dir, 'admin.json'), 'utf8'));
    assert.equal(stored.algorithm, 'scrypt');
    assert.equal(stored.password, undefined);
    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(path.join(dir, 'admin.json'))).mode & 0o777, 0o600);
    }
  } finally {
    if (previous === undefined) delete process.env.EVECHAIN_NODE_SETUP_TOKEN;
    else process.env.EVECHAIN_NODE_SETUP_TOKEN = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});


test('administrator recovery replaces the password with a single-use server token', async () => {
  const { dir, password } = await fixture();
  const previous = process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN;
  const recoveryToken = 'r'.repeat(64);
  process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN = recoveryToken;
  try {
    const auth = await createAuth(dir, { secureCookies: true });
    const req = request();
    const res = response();
    assert.equal(auth.status(req).recoveryEnabled, true);
    const newPassword = 'a-new-secure-password-with-enough-length';
    await auth.recover(req, res, { token: recoveryToken, password: newPassword });
    assert.equal(auth.authenticated({ headers: { cookie: res.headers['Set-Cookie'].split(';')[0] } }), true);
    await assert.rejects(
      () => auth.recover(request(), response(), { token: recoveryToken, password }),
      /already been used/
    );

    const reloaded = await createAuth(dir);
    await assert.rejects(
      () => reloaded.recover(request(), response(), {
        token: recoveryToken,
        password: 'another-secure-password-with-enough-length'
      }),
      /already been used/
    );
    const loginResponse = response();
    await reloaded.login(request(), loginResponse, newPassword);
    assert.match(loginResponse.headers['Set-Cookie'], /HttpOnly/);
  } finally {
    if (previous === undefined) delete process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN;
    else process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('administrator recovery is disabled without a server-issued token', async () => {
  const { dir } = await fixture();
  const previous = process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN;
  delete process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN;
  try {
    const auth = await createAuth(dir);
    assert.equal(auth.status(request()).recoveryEnabled, false);
    await assert.rejects(
      () => auth.recover(request(), response(), {
        token: 'x'.repeat(64),
        password: 'a-new-secure-password-with-enough-length'
      }),
      /recovery is disabled/
    );
  } finally {
    if (previous === undefined) delete process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN;
    else process.env.EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
