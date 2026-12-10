import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const execFile = promisify(execFileCallback);
const TRUSTED_BETA_CORE_REVISION = "8ecbb32628cb4b69abbff043da7a252e528210e5";

function binaryPaths() {
  const corePath = path.resolve(process.env.EVECHAIN_CORE_PATH || path.join(process.cwd(), '..', 'core'));
  const nodeBinary = path.resolve(process.env.EVECHAIN_NODE_BIN || path.join(corePath, 'target', 'release', 'evechain-node'));
  return { corePath, nodeBinary };
}

export function getCorePaths() {
  const { corePath, nodeBinary } = binaryPaths();
  return {
    corePath,
    nodeBinary,
    provisionScript: path.join(corePath, 'scripts', 'provision-independent-rpc-node.sh')
  };
}

async function runFile(file, args, options = {}) {
  try {
    const result = await execFile(file, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      timeout: options.timeout ?? 30000,
      maxBuffer: options.maxBuffer ?? 2 * 1024 * 1024,
      windowsHide: true
    });
    return { stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    const detail = String(error.stderr || error.stdout || error.message || 'Command failed')
      .replace(/\u001b\[[0-9;]*m/g, '')
      .trim()
      .slice(-4000);
    throw new Error(detail || 'Evechain command failed.');
  }
}

let coreInspectionPromise = null;
let coreInspectionAt = 0;
const CORE_INSPECTION_TTL_MS = 30000;

export async function inspectCore({ force = false } = {}) {
  if (!force && coreInspectionPromise && Date.now() - coreInspectionAt < CORE_INSPECTION_TTL_MS) {
    return coreInspectionPromise;
  }
  coreInspectionAt = Date.now();
  coreInspectionPromise = inspectCoreUncached().catch(error => {
    coreInspectionPromise = null;
    coreInspectionAt = 0;
    throw error;
  });
  return coreInspectionPromise;
}

async function inspectCoreUncached() {
  const { corePath, nodeBinary, provisionScript } = getCorePaths();
  const protocolSourcePath = path.join(corePath, 'crates', 'evechain-types', 'src', 'protocol_version.rs');
  const [binaryStat, scriptStat, protocolSource] = await Promise.all([
    fs.stat(nodeBinary).catch(error => ({ error })),
    fs.stat(provisionScript).catch(error => ({ error })),
    fs.readFile(protocolSourcePath, 'utf8').catch(() => '')
  ]);
  if (binaryStat.error || !binaryStat.isFile()) {
    return { ready: false, reason: 'The compiled evechain-node binary was not found.', corePath, nodeBinary };
  }
  if (scriptStat.error || !scriptStat.isFile()) {
    return { ready: false, reason: 'The official independent RPC provisioning script was not found in the Core checkout.', corePath, nodeBinary };
  }
  const protocolMatch = protocolSource.match(/PROTOCOL_VERSION:\s*&str\s*=\s*"([^"]+)"/);
  if (!protocolMatch) {
    return { ready: false, reason: 'Could not determine PROTOCOL_VERSION from the Core source checkout.', corePath, nodeBinary };
  }
  const protocolVersion = protocolMatch[1];
  let revision;
  try {
    const git = await runFile('git', ['rev-parse', 'HEAD'], { cwd: corePath, timeout: 10000 });
    revision = git.stdout.trim();
    if (revision !== TRUSTED_BETA_CORE_REVISION) {
      return {
        ready: false,
        reason: 'This Node Agent requires the Core revision with mandatory quorum-signed Beta manifest startup enforcement (' + TRUSTED_BETA_CORE_REVISION + '). Rebuild Core from the pinned revision.',
        corePath, nodeBinary, protocolVersion, revision
      };
    }
    const status = await runFile('git', ['status', '--porcelain'], { cwd: corePath, timeout: 10000 });
    if (status.stdout.trim()) return { ready: false, reason: 'Core checkout has uncommitted changes. Commit or discard them, then rebuild the node binary.', corePath, nodeBinary, protocolVersion, revision };
  } catch {
    return { ready: false, reason: 'Core source checkout is not a Git worktree.', corePath, nodeBinary, protocolVersion };
  }
  const proofPath = nodeBinary + '.build.json';
  let proof;
  try { proof = JSON.parse(await fs.readFile(proofPath, 'utf8')); } catch {
    return { ready: false, reason: 'No build provenance record exists. Run npm run build:core from this checkout.', corePath, nodeBinary, protocolVersion, revision };
  }
  if (proof.commit !== revision || proof.protocolVersion !== protocolVersion || proof.binaryPath !== nodeBinary) {
    return { ready: false, reason: 'The Core checkout changed after the node binary was built. Run npm run build:core again.', corePath, nodeBinary, protocolVersion, revision };
  }
  const { stdout } = await runFile(nodeBinary, ['--help']);
  const required = ['init-key', 'verify-genesis', 'verify-manifest'];
  const missing = required.filter(command => !stdout.includes(command));
  if (missing.length) {
    return {
      ready: false,
      reason: 'This node binary is older than the shared-Beta onboarding workflow. Missing commands: ' + missing.join(', '),
      corePath, nodeBinary, protocolVersion, revision
    };
  }
  return { ready: true, corePath, nodeBinary, revision, protocolVersion, builtAt: proof.builtAt };
}
export async function verifyGenesis(genesisPath) {
  const { nodeBinary } = getCorePaths();
  const { stdout } = await runFile(nodeBinary, ['verify-genesis', '--genesis-file', genesisPath]);
  let report;
  try { report = JSON.parse(stdout); } catch { throw new Error('Core returned an unreadable genesis verification report.'); }
  if (report.valid !== true || String(report.profile).toUpperCase() !== 'BETA') {
    throw new Error('Core did not accept this file as a valid shared Beta genesis.');
  }
  return report;
}

export async function verifyManifest(genesisPath, manifestPath) {
  const { nodeBinary } = getCorePaths();
  const { stdout } = await runFile(nodeBinary, [
    'verify-manifest', '--genesis-file', genesisPath, '--manifest-file', manifestPath
  ]);
  let report;
  try { report = JSON.parse(stdout); } catch { throw new Error('Core returned an unreadable manifest verification report.'); }
  if (report.valid !== true) throw new Error('Core rejected the signed network manifest.');
  return report;
}

export async function provisionRpcIdentity(operatorId, outputDir, passphrasePath) {
  const { corePath, nodeBinary, provisionScript } = getCorePaths();
  const env = {
    PATH: process.env.PATH || '/usr/bin:/bin',
    HOME: process.env.HOME || '',
    EVECHAIN_KEY_PASSPHRASE_FILE: passphrasePath,
    EVECHAIN_NODE_BIN: nodeBinary,
    LANG: 'C.UTF-8'
  };
  await runFile('/bin/bash', [provisionScript, operatorId, outputDir], {
    cwd: corePath, env, timeout: 60000, maxBuffer: 1024 * 1024
  });
  const publicPath = path.join(outputDir, 'provider-public.json');
  const publicMetadata = JSON.parse(await fs.readFile(publicPath, 'utf8'));
  if (publicMetadata.role !== 'NON_SIGNING_PUBLIC_NODE' ||
      publicMetadata.consensus_signer !== false ||
      !publicMetadata.node_id || !publicMetadata.peer_id) {
    throw new Error('Core provisioning did not return a complete non-signing node identity.');
  }
  return publicMetadata;
}
