import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const corePath = path.resolve(process.env.EVECHAIN_CORE_PATH || path.join(process.cwd(), '..', 'core'));
const nodeBinary = path.join(corePath, 'target', 'release', 'evechain-node');
const proofPath = nodeBinary + '.build.json';

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: 'inherit', env: process.env });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(command + ' exited with code ' + code)));
  });
}
function capture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: corePath, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => stdout += chunk);
    child.stderr.setEncoding('utf8').on('data', chunk => stderr += chunk);
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr.trim() || command + ' failed')));
  });
}

const gitRoot = await capture('git', ['rev-parse', '--show-toplevel']);
if (path.resolve(gitRoot) !== corePath) throw new Error('EVECHAIN_CORE_PATH must point to the root of the Evechain/core Git checkout.');

const revision = await capture('git', ['rev-parse', 'HEAD']);
const workingTree = await capture('git', ['status', '--porcelain']);
if (workingTree) throw new Error('Core checkout has uncommitted changes. Commit or discard them before building the node runtime.');
const protocolSource = await fs.readFile(path.join(corePath, 'crates/evechain-types/src/protocol_version.rs'), 'utf8');
const match = protocolSource.match(/PROTOCOL_VERSION:\s*&str\s*=\s*"([^"]+)"/);
if (!match) throw new Error('Could not read PROTOCOL_VERSION from Evechain Core.');

console.log('Building evechain-node from Core commit ' + revision);
console.log('Protocol: ' + match[1]);
console.log('Before continuing, confirm this exact Core commit has passed the required GitHub CI and node acceptance workflows.');

await run('cargo', ['build', '--locked', '--release', '-p', 'evechain-node'], { cwd: corePath });
const help = await capture(nodeBinary, ['--help']);
for (const command of ['init-key', 'verify-genesis', 'verify-manifest']) {
  if (!help.includes(command)) throw new Error('Built node binary is missing required command: ' + command);
}
const proof = {
  schemaVersion: 1,
  commit: revision,
  protocolVersion: match[1],
  binaryPath: nodeBinary,
  builtAt: new Date().toISOString()
};
await fs.writeFile(proofPath, JSON.stringify(proof, null, 2) + '\n', { mode: 0o600 });
await fs.chmod(proofPath, 0o600);
console.log('Node binary built and local source/build provenance recorded.');
console.log('Binary: ' + nodeBinary);
console.log('Provenance: ' + proofPath);
