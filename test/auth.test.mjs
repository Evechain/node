import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createAuth } from '../lib/auth.mjs';

const scrypt = promisify(crypto.scrypt);

async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'evechain-auth-test-'));
  const password = 'test-only-password-long-enough';
  const salt = crypto.randomBytes(32);
  const hash = await scrypt(password, salt, 64);
  await fs.writeFile(path.join(dir, 'admin.json'), JSON.stringify({
    version: 1, algorithm: 'scrypt',
    salt: salt.toString('base64'),
    hash: Buffer.from(hash).toString('base64')
  }), { mode: 0o600 });
  return { dir, password };
}

function request(origin = 'http://127.0.0.1:8787') {
  return { headers: { origin, host: '127.0.0.1:8787', cookie: '' }, socket: { remoteAddress: '127.0.0.1' } };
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
    await assert.rejects(() => auth.login(request('https://attacker.example'), response(), password), /Cross-origin/);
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
