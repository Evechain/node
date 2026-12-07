import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const root = path.resolve(process.env.EVECHAIN_NODE_DATA_DIR || path.join(process.cwd(), 'data'));
const adminPath = path.join(root, 'admin.json');

await fs.mkdir(root, { recursive: true, mode: 0o700 });
try {
  await fs.access(adminPath);
  throw new Error('An admin password is already configured. Do not overwrite it using setup-admin.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const password = crypto.randomBytes(36).toString('base64url');
const salt = crypto.randomBytes(32);
const hash = await scrypt(password, salt, 64);
const record = {
  version: 1,
  algorithm: 'scrypt',
  salt: salt.toString('base64'),
  hash: Buffer.from(hash).toString('base64'),
  createdAt: new Date().toISOString()
};
const handle = await fs.open(adminPath, 'wx', 0o600);
try {
  await handle.writeFile(JSON.stringify(record, null, 2) + '\n');
  await handle.sync();
} finally {
  await handle.close();
}
await fs.chmod(adminPath, 0o600);

console.log('\nEvechain Node Console admin password (shown once):\n');
console.log(password);
console.log('\nSave this password in a password manager. It is not stored in plaintext.');
console.log('Admin credential file: ' + adminPath);
console.log('Never commit the data directory or share the admin password.\n');
