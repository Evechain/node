import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { validateCreateRequest, validateBootstrapPeers, validateGenesisDocument } from './validation.mjs';
import { inspectCore, verifyGenesis, verifyManifest, provisionRpcIdentity } from './core.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mkdir = (dir, mode = 0o700) => fs.mkdir(dir, { recursive: true, mode });
const writePrivate = (file, value) => fs.writeFile(file, value, { mode: 0o600, flag: 'wx' });
const readState = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const writeState = async (file, state) => {
  const temporary = file + '.tmp';
  await fs.writeFile(temporary, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  await fs.rename(temporary, file);
};
const isLinux = process.platform === 'linux';

function isPidRunning(pid, expectedBinary) {
  if (!Number.isInteger(pid) || pid < 2) return false;
  try {
    process.kill(pid, 0);
    if (isLinux) {
      const command = fssync.readFileSync('/proc/' + pid + '/cmdline', 'utf8').replace(/\0/g, ' ');
      return command.includes(expectedBinary) && command.includes('run');
    }
    return true;
  } catch {
    return false;
  }
}

async function portIsFree(port, host) {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

function tomlString(value) {
  return JSON.stringify(String(value));
}

function buildRuntimeConfig(state, genesis) {
  const values = [
    'node_name = ' + tomlString(state.nodeName),
    ''
  ];
  return values.join('\n');
}

export class NodeManager {
  constructor({ dataDir, coreTools = {} }) {
    this.coreTools = {
      inspectCore: coreTools.inspectCore ?? inspectCore,
      verifyGenesis: coreTools.verifyGenesis ?? verifyGenesis,
      verifyManifest: coreTools.verifyManifest ?? verifyManifest
    };
    this.dataDir = path.resolve(dataDir);
    this.nodeDir = path.join(this.dataDir, 'node');
    this.stateFile = path.join(this.nodeDir, 'operator-state.json');
    this.state = null;
    this.locked = false;
    this.bootstrapCache = null;
    this.bootstrapCacheAt = 0;
  }

  async initialize() {
    if (!isLinux) throw new Error('The node operator controller currently requires Linux.');
    await mkdir(this.nodeDir);
    try { this.state = await readState(this.stateFile); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.state = null;
    }
    if (this.state) {
      try {
        if (this.state.networkManifestPath) {
          // Once a newer quorum-signed manifest is installed, the persisted active
          // hash/sequence is the anti-rollback anchor. Do not depend on the original
          // launch manifest remaining unexpired forever.
          const expectedNetworkId = String(process.env.EVECHAIN_BETA_NETWORK_ID || "").trim();
          const expectedCommitment = String(process.env.EVECHAIN_BETA_GENESIS_COMMITMENT || "").trim().toLowerCase();
          if (!expectedNetworkId || !expectedCommitment ||
              this.state.networkId !== expectedNetworkId ||
              String(this.state.genesisCommitment || "").toLowerCase() !== expectedCommitment) {
            throw new Error("The stored node identity does not match the independently pinned Beta genesis identity.");
          }
          await this.verifyInstalledNetworkManifest();
        } else {
          // Migrate legacy state only after verifying the independent launch pins.
          // Preserve a provider manifest already approved by the signer quorum rather
          // than silently downgrading an existing operator to the initial manifest.
          const canonical = await this.loadCanonicalNetwork();
          await this.verifyCanonicalArtifacts(canonical);
          if (this.state.networkId !== canonical.network.networkId ||
              String(this.state.genesisCommitment || "").toLowerCase() !== canonical.genesisCommitment ||
              this.state.protocolVersion !== canonical.network.protocolVersion) {
            throw new Error("The stored node identity does not match the independently pinned Beta genesis. The existing identity and ledger were preserved; node startup is blocked.");
          }
          this.state.trustedManifestHash = canonical.manifestHash;
          this.state.trustedManifestSequence = canonical.manifestSequence;
          if (this.state.manifestPath) {
            const legacyPath = path.resolve(this.state.manifestPath);
            const legacyStat = await fs.lstat(legacyPath);
            if (!legacyStat.isFile() || legacyStat.isSymbolicLink() || legacyStat.size > 2 * 1024 * 1024) {
              throw new Error("The previously approved network manifest is missing, unsafe or too large.");
            }
            const legacyReport = await this.coreTools.verifyManifest(this.state.genesisPath, legacyPath);
            if (legacyReport.network_id !== canonical.network.networkId ||
                String(legacyReport.genesis_commitment || "").toLowerCase() !== canonical.genesisCommitment ||
                Number(legacyReport.sequence) < canonical.manifestSequence ||
                (Number(legacyReport.sequence) === canonical.manifestSequence &&
                 String(legacyReport.manifest_hash || "").toLowerCase() !== canonical.manifestHash)) {
              throw new Error("The previously approved network manifest does not extend the independently pinned Beta launch manifest.");
            }
            const legacyManifest = JSON.parse(await fs.readFile(legacyPath, "utf8"));
            this.state.networkManifestPath = legacyPath;
            this.state.manifestHash = legacyReport.manifest_hash;
            this.state.manifestSequence = legacyReport.sequence;
            this.state.bootstrapPeers = validateBootstrapPeers(legacyManifest.bootstrap_peers);
          } else {
            this.state.networkManifestPath = canonical.manifestPath;
            this.state.manifestHash = canonical.manifestHash;
            this.state.manifestSequence = canonical.manifestSequence;
            this.state.bootstrapPeers = canonical.bootstrapPeers;
            this.state.manifestApproved = false;
          }
          await this.verifyInstalledNetworkManifest();
        }
        await this.save();
      } catch (error) {
        let stopFailure = null;
        if (this.isRunning()) {
          try { await this.stop(); } catch (stopError) { stopFailure = stopError; }
        }
        this.state.desiredRunning = false;
        if (!this.isRunning()) this.state.pid = null;
        this.state.lastError = "Beta startup blocked by network trust verification: " + error.message +
          (stopFailure ? " The existing node process could not be confirmed stopped: " + stopFailure.message : "");
        await this.save();
      }
    }
    if (this.state?.desiredRunning && !this.isRunning()) {
      try {
        await this.start();
      } catch (error) {
        this.state.lastError = error.message;
        this.state.desiredRunning = false;
        await this.save();
      }
    }
  }

  async save() {
    if (this.state) await writeState(this.stateFile, this.state);
  }

  async coreStatus() {
    return this.coreTools.inspectCore();
  }

  async loadCanonicalNetwork() {
    const expectedNetworkId = String(process.env.EVECHAIN_BETA_NETWORK_ID || "").trim();
    const genesisPathValue = process.env.EVECHAIN_BETA_GENESIS_FILE || "";
    const commitment = String(process.env.EVECHAIN_BETA_GENESIS_COMMITMENT || "").trim().toLowerCase();
    const manifestPathValue = process.env.EVECHAIN_BETA_MANIFEST_FILE || "";
    const expectedManifestHash = String(process.env.EVECHAIN_BETA_MANIFEST_HASH || "").trim().toLowerCase();
    const expectedManifestSequence = Number(process.env.EVECHAIN_BETA_MANIFEST_SEQUENCE);
    if (!expectedNetworkId || !genesisPathValue || !manifestPathValue ||
        !/^[a-f0-9]{64}$/.test(commitment) ||
        !/^[a-f0-9]{64}$/.test(expectedManifestHash) ||
        !Number.isSafeInteger(expectedManifestSequence) || expectedManifestSequence < 1) {
      throw new Error("The server has not been configured with the canonical Beta network ID, shared genesis, independently pinned BLAKE3 genesis commitment, quorum-signed NetworkManifest v2, manifest hash and sequence. Install the launch-operator trust package; never substitute a local peer list.");
    }
    const genesisPath = path.resolve(genesisPathValue);
    const manifestPath = path.resolve(manifestPathValue);
    const [genesisStat, manifestStat] = await Promise.all([fs.lstat(genesisPath), fs.lstat(manifestPath)]);
    if (!genesisStat.isFile() || genesisStat.isSymbolicLink() ||
        !manifestStat.isFile() || manifestStat.isSymbolicLink() ||
        genesisStat.size > 5 * 1024 * 1024 || manifestStat.size > 2 * 1024 * 1024) {
      throw new Error("Canonical Beta genesis and signed manifest must be bounded-size regular files, not symlinks.");
    }
    const [genesisJson, manifestJson] = await Promise.all([fs.readFile(genesisPath, "utf8"), fs.readFile(manifestPath, "utf8")]);
    let genesisDocument;
    let manifest;
    try { genesisDocument = JSON.parse(genesisJson); manifest = JSON.parse(manifestJson); }
    catch { throw new Error("The server-side canonical Beta genesis or signed network manifest is not valid JSON."); }
    const network = validateGenesisDocument(genesisDocument);
    if (network.networkId !== expectedNetworkId) throw new Error("The configured Beta genesis network ID does not match the independently published EVECHAIN_BETA_NETWORK_ID.");
    if (String(manifest.profile || "").toUpperCase() !== "BETA" ||
        manifest.network_id !== expectedNetworkId ||
        String(manifest.genesis_commitment || "").toLowerCase() !== commitment ||
        Number(manifest.sequence) !== expectedManifestSequence) {
      throw new Error("The signed manifest profile, network ID, genesis commitment or sequence does not match the independent Beta trust pins.");
    }
    if (manifest.protocol_version !== network.protocolVersion) throw new Error("The signed manifest protocol version does not match the canonical Beta genesis.");
    const bootstrapPeers = validateBootstrapPeers(manifest.bootstrap_peers);
    return { genesisPath, genesisJson, genesisCommitment: commitment, manifestPath, manifestJson, manifest,
      manifestHash: expectedManifestHash, manifestSequence: expectedManifestSequence, bootstrapPeers, network };
  }

  async verifyCanonicalArtifacts(canonical) {
    const genesisReport = await this.coreTools.verifyGenesis(canonical.genesisPath);
    if (genesisReport.network_id !== canonical.network.networkId ||
        String(genesisReport.genesis_commitment || "").toLowerCase() !== canonical.genesisCommitment) {
      throw new Error("Core's computed Beta genesis identity does not match the independent network ID and BLAKE3 commitment pins.");
    }
    const manifestReport = await this.coreTools.verifyManifest(canonical.genesisPath, canonical.manifestPath);
    if (manifestReport.network_id !== canonical.network.networkId ||
        String(manifestReport.genesis_commitment || "").toLowerCase() !== canonical.genesisCommitment ||
        String(manifestReport.manifest_hash || "").toLowerCase() !== canonical.manifestHash ||
        Number(manifestReport.sequence) !== canonical.manifestSequence) {
      throw new Error("Core's quorum verification report does not match the independently pinned NetworkManifest hash, sequence and Beta identity.");
    }
    return { genesisReport, manifestReport };
  }

  async verifyInstalledNetworkManifest() {
    if (!this.state) throw new Error("No node has been provisioned.");
    const s = this.state;
    if (!s.networkManifestPath || !/^[a-f0-9]{64}$/.test(String(s.manifestHash || "")) ||
        !Number.isSafeInteger(Number(s.manifestSequence)) || Number(s.manifestSequence) < 1) {
      throw new Error("The node has no persisted, independently verified signed network manifest.");
    }
    const [genesisStat, manifestStat] = await Promise.all([
      fs.lstat(s.genesisPath),
      fs.lstat(s.networkManifestPath)
    ]);
    if (!genesisStat.isFile() || genesisStat.isSymbolicLink() ||
        !manifestStat.isFile() || manifestStat.isSymbolicLink() ||
        genesisStat.size > 5 * 1024 * 1024 || manifestStat.size > 2 * 1024 * 1024) {
      throw new Error("Stored genesis and signed manifest must be bounded-size regular files, not symlinks.");
    }
    const genesisReport = await this.coreTools.verifyGenesis(s.genesisPath);
    if (genesisReport.network_id !== s.networkId ||
        String(genesisReport.genesis_commitment || "").toLowerCase() !== String(s.genesisCommitment).toLowerCase()) {
      throw new Error("The node's stored genesis no longer matches its provisioned network identity.");
    }
    const manifestReport = await this.coreTools.verifyManifest(s.genesisPath, s.networkManifestPath);
    if (String(manifestReport.manifest_hash || "").toLowerCase() !== String(s.manifestHash).toLowerCase() ||
        Number(manifestReport.sequence) !== Number(s.manifestSequence) ||
        manifestReport.network_id !== s.networkId ||
        String(manifestReport.genesis_commitment || "").toLowerCase() !== String(s.genesisCommitment).toLowerCase()) {
      throw new Error("The installed quorum-signed network manifest does not match the persisted trusted hash, sequence or genesis.");
    }
    const manifest = JSON.parse(await fs.readFile(s.networkManifestPath, "utf8"));
    s.bootstrapPeers = validateBootstrapPeers(manifest.bootstrap_peers);
    return { genesisReport, manifestReport, manifest };
  }
  async networkBootstrap(coreState = null) {
    const now = Date.now();
    if (this.bootstrapCache && now - this.bootstrapCacheAt < 30000) return this.bootstrapCache;
    const core = coreState || await this.coreTools.inspectCore();
    if (!core.ready) {
      this.bootstrapCache = { ready: false, reason: core.reason };
      this.bootstrapCacheAt = now;
      return this.bootstrapCache;
    }
    let result;
    try {
      let networkId;
      let profile;
      let protocolVersion;
      let genesisCommitment;
      let signerSetHash;
      let activeSigners;
      let quorumThresholdBps;
      let manifestHash;
      let manifestSequence;
      let bootstrapPeerCount;
      if (this.state?.networkManifestPath) {
        const verified = await this.verifyInstalledNetworkManifest();
        networkId = verified.genesisReport.network_id;
        profile = verified.genesisReport.profile;
        protocolVersion = verified.manifest.protocol_version;
        genesisCommitment = verified.genesisReport.genesis_commitment;
        signerSetHash = verified.genesisReport.signer_set_hash;
        activeSigners = verified.genesisReport.active_signers;
        quorumThresholdBps = verified.genesisReport.quorum_threshold_bps;
        manifestHash = verified.manifestReport.manifest_hash;
        manifestSequence = verified.manifestReport.sequence;
        bootstrapPeerCount = verified.manifest.bootstrap_peers.length;
      } else {
        const canonical = await this.loadCanonicalNetwork();
        if (canonical.network.protocolVersion !== core.protocolVersion) {
          throw new Error("The canonical Beta genesis protocol does not match the installed Core binary.");
        }
        const verified = await this.verifyCanonicalArtifacts(canonical);
        networkId = verified.genesisReport.network_id;
        profile = verified.genesisReport.profile;
        protocolVersion = canonical.network.protocolVersion;
        genesisCommitment = verified.genesisReport.genesis_commitment;
        signerSetHash = verified.genesisReport.signer_set_hash;
        activeSigners = verified.genesisReport.active_signers;
        quorumThresholdBps = verified.genesisReport.quorum_threshold_bps;
        manifestHash = verified.manifestReport.manifest_hash;
        manifestSequence = verified.manifestReport.sequence;
        bootstrapPeerCount = canonical.bootstrapPeers.length;
      }
      if (activeSigners < 4) throw new Error("The canonical Beta genesis has fewer than four active signers.");
      result = { ready: true, networkId, profile, protocolVersion, genesisCommitment, signerSetHash,
        activeSigners, quorumThresholdBps, manifestHash, manifestSequence, bootstrapPeerCount };
    } catch (error) { result = { ready: false, reason: error.message }; }
    this.bootstrapCache = result;
    this.bootstrapCacheAt = Date.now();
    return result;
  }
  async preflight(body, coreState = null) {
    const core = coreState || await this.coreTools.inspectCore({ force: true });
    if (!core.ready) throw new Error(core.reason);
    const canonical = await this.loadCanonicalNetwork();
    if (canonical.network.protocolVersion !== core.protocolVersion) throw new Error("The canonical Beta genesis protocol does not match this Core build (" + core.protocolVersion + ").");
    const verified = await this.verifyCanonicalArtifacts(canonical);
    const report = verified.genesisReport;
    if (report.quorum_threshold_bps < 6667 || report.quorum_threshold_bps > 10000) throw new Error("The canonical Beta genesis quorum threshold is outside the supported BFT range.");
    if (report.active_signers < 4) throw new Error("Core did not verify at least four active Beta signers.");
    const validated = validateCreateRequest({ ...body, passphrase: "preflight-only-placeholder-passphrase",
      genesisJson: canonical.genesisJson, bootstrapPeers: canonical.bootstrapPeers });
    const [p2pFree, apiFree] = await Promise.all([
      portIsFree(validated.p2pPort, "0.0.0.0"), portIsFree(validated.apiPort, "127.0.0.1")
    ]);
    if (!p2pFree) throw new Error("P2P TCP port " + validated.p2pPort + " is already in use.");
    if (!apiFree) throw new Error("Local API port " + validated.apiPort + " is already in use.");
    return {
      ready: true,
      network: {
        networkId: report.network_id, profile: report.profile, genesisCommitment: report.genesis_commitment,
        signerSetHash: report.signer_set_hash, activeSigners: report.active_signers,
        quorumThresholdBps: report.quorum_threshold_bps, manifestHash: verified.manifestReport.manifest_hash,
        manifestSequence: verified.manifestReport.sequence, protocolVersion: validated.network.protocolVersion
      },
      bootstrapPeerCount: canonical.bootstrapPeers.length, rpcUrl: validated.publicApiUrl,
      warnings: [
        "The RPC HTTPS hostname must already resolve to this host and be served by the configured TLS reverse proxy.",
        "The node is non-signing and will not become an approved RPC provider until its exact identity is included in a later quorum-signed NetworkManifest v2.",
        "Bootstrap peers come exclusively from the verified, independently pinned NetworkManifest v2; unsigned local peer overrides are not accepted.",
        "The selected public P2P port must be allowed by the host firewall and reachable from the Internet."
      ]
    };
  }
  async create(body) {
    if (this.locked) throw new Error('Another node operation is in progress.');
    if (this.state) throw new Error('This controller already has a provisioned node. Stop it or use the existing node controls.');
    this.locked = true;
    let nodePath;
    let nodePathCreated = false;
    try {
      const canonical = await this.loadCanonicalNetwork();
      const validated = validateCreateRequest({
        ...body,
        genesisJson: canonical.genesisJson,
        bootstrapPeers: canonical.bootstrapPeers
      });
      const core = await this.coreTools.inspectCore({ force: true });
      if (!core.ready) throw new Error(core.reason);
      const preflight = await this.preflight(body, core);
      const genesis = JSON.parse(validated.genesisJson);
      const nodeName = validated.nodeName;
      const operatorSlug = validated.operatorId.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
      nodePath = path.join(this.nodeDir, operatorSlug);
      await fs.mkdir(nodePath, { mode: 0o700 });
      nodePathCreated = true;
      const identityDir = path.join(nodePath, 'identity');
      const storageDir = path.join(nodePath, 'ledger');
      await mkdir(storageDir);
      const genesisPath = path.join(nodePath, 'genesis.json');
      const configPath = path.join(nodePath, 'node.toml');
      const passphrasePath = path.join(nodePath, 'node-passphrase');
      await fs.writeFile(genesisPath, validated.genesisJson, { mode: 0o644, flag: 'wx' });
      await writePrivate(passphrasePath, validated.passphrase + '\n');
      await fs.writeFile(configPath, buildRuntimeConfig({ nodeName }, genesis), { mode: 0o600, flag: 'wx' });

      const publicIdentity = await provisionRpcIdentity(validated.operatorId, identityDir, passphrasePath);
      const verified = await this.coreTools.verifyGenesis(genesisPath);
      if (verified.genesis_commitment !== preflight.network.genesisCommitment) {
        throw new Error('Genesis commitment changed between preflight and provisioning.');
      }

      this.state = {
        schemaVersion: 1,
        operatorId: validated.operatorId,
        nodeName,
        profile: 'BETA',
        networkId: verified.network_id,
        protocolVersion: validated.network.protocolVersion,
        genesisCommitment: verified.genesis_commitment,
        signerSetHash: verified.signer_set_hash,
        quorumThresholdBps: verified.quorum_threshold_bps,
        activeSigners: verified.active_signers,
        nodeId: publicIdentity.node_id,
        peerId: publicIdentity.peer_id,
        publicHost: validated.publicHost,
        publicApiUrl: validated.publicApiUrl,
        p2pPort: validated.p2pPort,
        apiPort: validated.apiPort,
        bootstrapPeers: canonical.bootstrapPeers,
        networkManifestPath: canonical.manifestPath,
        trustedManifestHash: canonical.manifestHash,
        trustedManifestSequence: canonical.manifestSequence,
        manifestHash: canonical.manifestHash,
        manifestSequence: canonical.manifestSequence,
        nodePath,
        genesisPath,
        configPath,
        storagePath: storageDir,
        identityPath: path.join(identityDir, 'node-identity.json'),
        passphrasePath,
        publicIdentityPath: path.join(identityDir, 'provider-public.json'),
        binaryPath: core.nodeBinary,
        corePath: core.corePath,
        coreRevision: core.revision,
        manifestPath: null,
        manifestApproved: false,
        desiredRunning: false,
        pid: null,
        createdAt: new Date().toISOString(),
        lastError: null
      };
      await this.save();
      await this.start();
      return await this.getStatus();
    } catch (error) {
      if (this.state) {
        this.state.lastError = error.message;
        this.state.desiredRunning = false;
        await this.save();
      } else if (nodePath && nodePathCreated) {
        await fs.rm(nodePath, { recursive: true, force: true });
      }
      throw error;
    } finally {
      this.locked = false;
    }
  }

  runtimeEnvironment() {
    const s = this.state;
    const genesis = JSON.parse(fssync.readFileSync(s.genesisPath, 'utf8'));
    const env = {
      PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
      HOME: s.nodePath,
      LANG: 'C.UTF-8',
      RUST_LOG: 'info',
      EVECHAIN_ID: s.networkId,
      EVECHAIN_NAME: String(genesis.network_name || 'Evechain Beta'),
      EVECHAIN_PROFILE: 'BETA',
      EVECHAIN_PROTOCOL_VERSION: s.protocolVersion,
      EVECHAIN_NODE_KIND: 'FULL_NODE',
      EVECHAIN_ENABLE_SIGNER: 'false',
      EVECHAIN_ENABLE_P2P: 'true',
      EVECHAIN_ENABLE_PUBLIC_API: 'true',
      EVECHAIN_P2P_LISTEN_ADDRS: '/ip4/0.0.0.0/tcp/' + s.p2pPort,
      EVECHAIN_ADVERTISED_ADDRS: process.env.EVECHAIN_NODE_DISABLE_ADVERTISED_P2P === 'true' ? '' : '/' + (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s.publicHost) ? 'ip4' : 'dns4') + '/' + s.publicHost + '/tcp/' + s.p2pPort + '/p2p/' + s.peerId,
      EVECHAIN_BOOTSTRAP_PEERS: s.bootstrapPeers.join(','),
      EVECHAIN_NETWORK_MANIFEST_FILE: s.networkManifestPath,
      EVECHAIN_DISCOVERY_MODE: 'hybrid',
      EVECHAIN_API_LISTEN_ADDR: (process.env.EVECHAIN_NODE_API_LISTEN_HOST || '127.0.0.1') + ':' + s.apiPort,
      EVECHAIN_PUBLIC_API: s.publicApiUrl,
      EVECHAIN_STORAGE_PATH: s.storagePath,
      EVECHAIN_NODE_IDENTITY: s.identityPath,
      EVECHAIN_KEY_PASSPHRASE_FILE: s.passphrasePath,
      EVECHAIN_GENESIS_FILE: s.genesisPath,
      EVECHAIN_QUORUM_THRESHOLD_BPS: String(s.quorumThresholdBps),
      EVECHAIN_ALLOW_BOOTSTRAP_ATLAS: String(genesis.allow_bootstrap_atlas === true),
      EVECHAIN_DRAIN_POLICY: JSON.stringify(genesis.drain_policy),
      EVECHAIN_ALLOW_LOCAL_P2P: 'false',
      EVECHAIN_TLS_CONFIGURATION: JSON.stringify({ enabled: false, cert_path: '', key_path: '', terminated_by_reverse_proxy: true })
    };
    if (typeof genesis.web4_enabled === 'boolean') env.EVECHAIN_WEB4_ENABLED = String(genesis.web4_enabled);
    return env;
  }

  async start() {
    if (!this.state) throw new Error('Provision a node before starting it.');
    if (this.isRunning()) return this.getStatus();
    await this.verifyInstalledNetworkManifest();
    if (!isPidRunning(this.state.pid, this.state.binaryPath)) this.state.pid = null;
    const logPath = path.join(this.state.nodePath, 'node.log');
    const fd = fssync.openSync(logPath, 'a', 0o600);
    let child;
    try {
      child = spawn(this.state.binaryPath, ['--config', this.state.configPath, 'run'], {
        cwd: this.state.nodePath,
        env: this.runtimeEnvironment(),
        detached: true,
        stdio: ['ignore', fd, fd],
        windowsHide: true
      });
    } finally {
      fssync.closeSync(fd);
    }
    child.on('error', error => {
      if (this.state) {
        this.state.lastError = 'Could not start evechain-node: ' + error.message;
        this.state.desiredRunning = false;
        this.save().catch(() => {});
      }
    });
    await new Promise(resolve => setTimeout(resolve, 350));
    if (!child.pid || !isPidRunning(child.pid, this.state.binaryPath)) {
      this.state.pid = null;
      this.state.desiredRunning = false;
      await this.save();
      throw new Error('evechain-node exited during startup. Inspect the node logs before retrying.');
    }
    child.unref();
    this.state.pid = child.pid;
    this.state.desiredRunning = true;
    this.state.lastError = null;
    await this.save();
    return this.getStatus();
  }

  isRunning() {
    return Boolean(this.state && isPidRunning(this.state.pid, this.state.binaryPath));
  }

  async stop() {
    if (!this.state) throw new Error('No node has been provisioned.');
    this.state.desiredRunning = false;
    await this.save();
    const pid = this.state.pid;
    if (!isPidRunning(pid, this.state.binaryPath)) {
      this.state.pid = null;
      await this.save();
      return this.getStatus();
    }
    process.kill(pid, 'SIGTERM');
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (!isPidRunning(pid, this.state.binaryPath)) {
        this.state.pid = null;
        await this.save();
        return this.getStatus();
      }
      await sleep(500);
    }
    throw new Error('Node did not stop within 30 seconds. It has not been force-killed; inspect logs and storage health.');
  }

  async restart() {
    if (!this.state) throw new Error('No node has been provisioned.');
    await this.stop();
    return this.start();
  }

  async installManifest(manifestJson) {
    if (!this.state) throw new Error('Provision a node before registering its provider identity.');
    if (Buffer.byteLength(String(manifestJson), 'utf8') > 2 * 1024 * 1024) {
      throw new Error('Network manifest must be no larger than 2 MiB.');
    }
    let manifest;
    try { manifest = JSON.parse(String(manifestJson)); } catch { throw new Error('Manifest is not valid JSON.'); }
    const tempPath = path.join(this.state.nodePath, 'manifest-candidate.json');
    await fs.writeFile(tempPath, JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    try {
      const report = await this.coreTools.verifyManifest(this.state.genesisPath, tempPath);
      if (report.genesis_commitment !== this.state.genesisCommitment) {
        throw new Error('Manifest does not bind to this node’s canonical genesis commitment.');
      }
      const previousHash = String(this.state.manifestHash || '').trim().toLowerCase();
      const previousSequence = Number(this.state.manifestSequence);
      if (!/^[a-f0-9]{64}$/.test(previousHash) ||
          !Number.isSafeInteger(previousSequence) || previousSequence < 1 ||
          Number(manifest.sequence) !== previousSequence + 1 ||
          String(manifest.previous_manifest_hash || '').toLowerCase() !== previousHash) {
        throw new Error('Manifest update must increment the persisted trusted sequence by one and reference the exact previously accepted manifest hash.');
      }
      const endpoints = Array.isArray(manifest.rpc_endpoints) ? manifest.rpc_endpoints : [];
      const expectedOrigin = new URL(this.state.publicApiUrl).origin;
      const registered = endpoints.some(endpoint => {
        let endpointOrigin = '';
        try { endpointOrigin = new URL(endpoint.url).origin; } catch { return false; }
        return endpointOrigin === expectedOrigin &&
          endpoint.operator_id === this.state.operatorId &&
          endpoint.node_id === this.state.nodeId &&
          endpoint.peer_id === this.state.peerId;
      });
      // A quorum-signed manifest is valid network configuration even when this
      // node is not one of its approved RPC providers. Provider approval is separate.
      if (!Array.isArray(manifest.bootstrap_peers) || manifest.bootstrap_peers.length < 2) {
        throw new Error('The verified manifest must contain at least two bootstrap peers.');
      }
      const nextPeers = validateBootstrapPeers(manifest.bootstrap_peers);
      const target = path.join(this.state.nodePath, 'network-manifest.json');
      await fs.chmod(tempPath, 0o644);
      await fs.rename(tempPath, target);
      this.state.networkManifestPath = target;
      this.state.manifestHash = report.manifest_hash;
      this.state.manifestSequence = report.sequence;
      this.state.bootstrapPeers = nextPeers;
      this.state.manifestApproved = registered;
      await this.save();
      if (this.isRunning()) await this.restart();
      return {
        installed: true,
        providerApproved: registered,
        manifestHash: report.manifest_hash,
        sequence: report.sequence
      };
    } finally {
      await fs.rm(tempPath, { force: true });
    }
  }

  async getStatus() {
    if (!this.state) return { provisioned: false, running: false };
    const running = this.isRunning();
    const result = {
      provisioned: true,
      running,
      desiredRunning: this.state.desiredRunning,
      pid: running ? this.state.pid : null,
      nodeName: this.state.nodeName,
      operatorId: this.state.operatorId,
      nodeId: this.state.nodeId,
      peerId: this.state.peerId,
      profile: this.state.profile,
      networkId: this.state.networkId,
      protocolVersion: this.state.protocolVersion,
      genesisCommitment: this.state.genesisCommitment,
      signerSetHash: this.state.signerSetHash,
      activeSigners: this.state.activeSigners,
      quorumThresholdBps: this.state.quorumThresholdBps,
      signer: false,
      publicHost: this.state.publicHost,
      publicApiUrl: this.state.publicApiUrl,
      p2pPort: this.state.p2pPort,
      apiPort: this.state.apiPort,
      bootstrapPeers: this.state.bootstrapPeers,
      manifestApproved: this.state.manifestApproved,
      manifestHash: this.state.manifestHash,
      manifestSequence: this.state.manifestSequence,
      createdAt: this.state.createdAt,
      lastError: this.state.lastError
    };
    if (!running) return { ...result, health: null, network: null, consensus: null };
    const base = 'http://127.0.0.1:' + this.state.apiPort;
    const get = async route => {
      try {
        const response = await fetch(base + route, { signal: AbortSignal.timeout(2500), headers: { accept: 'application/json' } });
        if (!response.ok) return { available: false, status: response.status };
        return await response.json();
      } catch {
        return { available: false };
      }
    };
    const [health, ready, network, consensus] = await Promise.all([
      get('/healthz'), get('/readyz'), get('/v1/network/status'), get('/v1/consensus/status')
    ]);
    return {
      ...result,
      health: { ...health, available: health.available !== false, ready: ready.available !== false },
      network: network.available === false ? null : network,
      consensus: consensus.available === false ? null : consensus
    };
  }

  async getLogs() {
    if (!this.state) return '';
    try {
      const log = await fs.readFile(path.join(this.state.nodePath, 'node.log'), 'utf8');
      return log.slice(-120000);
    } catch { return ''; }
  }

  async getProviderMetadata() {
    if (!this.state) throw new Error('No node has been provisioned.');
    return JSON.parse(await fs.readFile(this.state.publicIdentityPath, 'utf8'));
  }

  async restore() {
    if (this.state?.desiredRunning && !this.isRunning()) {
      this.state.pid = null;
      return this.start();
    }
    return this.getStatus();
  }
}
