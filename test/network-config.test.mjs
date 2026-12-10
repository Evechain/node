import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NodeManager } from '../lib/node-manager.mjs';

const peerA = '/dns4/seed-a.evechain.net/tcp/9000/p2p/QmYwAPJzv5CZsnAzt8auVTLV7E4g6C3zG5C7P4uR7JX9f1';
const peerB = '/dns4/seed-b.evechain.net/tcp/9000/p2p/QmYwAPJzv5CZsnAzt8auVTLV7E4g6C3zG5C7P4uR7JX9f2';

async function withCanonicalFiles(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'evechain-network-config-test-'));
  const genesisPath = path.join(directory, 'genesis.json');
  const manifestPath = path.join(directory, 'network-manifest.json');
  const binaryPath = path.join(directory, 'evechain-node');
  const genesis = {
    profile: 'BETA', network_id: 'evechain-beta', protocol_version: 'vector-network/2.0.0',
    network_name: 'Evechain Beta',
    initial_signers: [
      { signer_id: 'signer-a', node_id: 'node-a', active: true, weight: 100 },
      { signer_id: 'signer-b', node_id: 'node-b', active: true, weight: 100 },
      { signer_id: 'signer-c', node_id: 'node-c', active: true, weight: 100 },
      { signer_id: 'signer-d', node_id: 'node-d', active: true, weight: 100 }
    ], drain_policy: {}
  };
  const manifest = {
    manifest_version: 2, profile: 'BETA', network_id: 'evechain-beta',
    genesis_commitment: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', protocol_version: 'vector-network/2.0.0',
    signer_epoch: 1, signer_set_hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', quorum_threshold_bps: 6667,
    sequence: 1, previous_manifest_hash: null, issued_at_ms: 1, expires_at_ms: 4102444800000,
    rpc_endpoints: [
      { url: 'https://rpc-a.evechain.net', operator_id: 'operator-a', node_id: 'rpc-a', peer_id: 'peer-a' },
      { url: 'https://rpc-b.evechain.net', operator_id: 'operator-b', node_id: 'rpc-b', peer_id: 'peer-b' }
    ], bootstrap_peers: [peerA, peerB], signatures: []
  };
  await fs.writeFile(genesisPath, JSON.stringify(genesis));
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
  const fakeCli = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === 'verify-genesis') process.stdout.write(JSON.stringify({valid:true,profile:'BETA',network_id:'evechain-beta',genesis_commitment:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',signer_set_hash:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',active_signers:4,quorum_threshold_bps:6667}));
else if (args[0] === 'verify-manifest') {
  const manifestPath = args[args.indexOf('--manifest-file') + 1];
  const manifest = JSON.parse(require('node:fs').readFileSync(manifestPath, 'utf8'));
  process.stdout.write(JSON.stringify({valid:true,profile:'BETA',network_id:'evechain-beta',genesis_commitment:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',manifest_hash:manifest.sequence === 1 ? 'c'.repeat(64) : 'd'.repeat(64),sequence:manifest.sequence,quorum_threshold_bps:6667,rpc_provider_count:2,bootstrap_peer_count:manifest.bootstrap_peers.length}));
}
else process.stdout.write('init-key verify-genesis verify-manifest');
`;
  await fs.writeFile(binaryPath, fakeCli, { mode: 0o700 });
  const names = ['EVECHAIN_BETA_NETWORK_ID','EVECHAIN_BETA_GENESIS_FILE','EVECHAIN_BETA_GENESIS_COMMITMENT','EVECHAIN_BETA_MANIFEST_FILE','EVECHAIN_BETA_MANIFEST_HASH','EVECHAIN_BETA_MANIFEST_SEQUENCE','EVECHAIN_NODE_BIN','EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  process.env.EVECHAIN_BETA_NETWORK_ID = 'evechain-beta';
  process.env.EVECHAIN_BETA_GENESIS_FILE = genesisPath;
  process.env.EVECHAIN_BETA_GENESIS_COMMITMENT = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  process.env.EVECHAIN_BETA_MANIFEST_FILE = manifestPath;
  process.env.EVECHAIN_BETA_MANIFEST_HASH = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
  process.env.EVECHAIN_BETA_MANIFEST_SEQUENCE = '1';
  process.env.EVECHAIN_NODE_BIN = binaryPath;
  try { await run({ directory, genesisPath, manifestPath }); }
  finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('loads only bootstrap peers contained in the independently hash-pinned NetworkManifest v2', async () => {
  await withCanonicalFiles(async ({ directory }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    const result = await manager.loadCanonicalNetwork();
    assert.equal(result.network.networkId, 'evechain-beta');
    assert.equal(result.genesisCommitment, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(result.manifestHash, 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc');
    assert.equal(result.manifestSequence, 1);
    assert.deepEqual(result.bootstrapPeers, [peerA, peerB]);
    const verified = await manager.verifyCanonicalArtifacts(result);
    assert.equal(verified.manifestReport.manifest_hash, 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc');
  });
});

test('rejects a missing manifest trust pin even when legacy unsigned peer-list variables exist', async () => {
  await withCanonicalFiles(async ({ directory }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    delete process.env.EVECHAIN_BETA_MANIFEST_HASH;
    process.env.EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE = '/tmp/old-peers.json';
    await assert.rejects(() => manager.loadCanonicalNetwork(), /quorum-signed NetworkManifest v2/);
  });
});

test('rejects mismatched network ID, manifest sequence and malformed signed peers', async () => {
  await withCanonicalFiles(async ({ directory, manifestPath }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    process.env.EVECHAIN_BETA_NETWORK_ID = 'another-beta';
    await assert.rejects(() => manager.loadCanonicalNetwork(), /does not match/);
    process.env.EVECHAIN_BETA_NETWORK_ID = 'evechain-beta';
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    manifest.sequence = 2;
    await fs.writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(() => manager.loadCanonicalNetwork(), /sequence/);
    manifest.sequence = 1;
    manifest.bootstrap_peers = [peerA.slice(1), peerB];
    await fs.writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(() => manager.loadCanonicalNetwork(), /begin with a slash/);
  });
});


test('accepts a chained signed manifest after the previous manifest expires without rolling back its pinned sequence', async () => {
  await withCanonicalFiles(async ({ directory, genesisPath, manifestPath }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    const expiredPrevious = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    expiredPrevious.expires_at_ms = 1;
    await fs.writeFile(manifestPath, JSON.stringify(expiredPrevious));
    const nodePath = path.join(directory, 'node');
    await fs.mkdir(nodePath);
    await fs.mkdir(manager.nodeDir, { recursive: true });
    manager.state = {
      operatorId: 'my-operator',
      nodeId: 'local-node',
      peerId: 'local-peer',
      publicApiUrl: 'https://rpc-local.evechain.net',
      genesisPath,
      genesisCommitment: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      networkId: 'evechain-beta',
      nodePath,
      networkManifestPath: manifestPath,
      manifestHash: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      manifestSequence: 1,
      manifestApproved: false,
      bootstrapPeers: [peerA, peerB],
      desiredRunning: false
    };
    const nextManifest = {
      manifest_version: 2, profile: 'BETA', network_id: 'evechain-beta',
      genesis_commitment: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      protocol_version: 'vector-network/2.0.0', signer_epoch: 1,
      signer_set_hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      quorum_threshold_bps: 6667, sequence: 2,
      previous_manifest_hash: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      issued_at_ms: 1, expires_at_ms: 4102444800000,
      rpc_endpoints: [
        { url: 'https://rpc-a.evechain.net', operator_id: 'operator-a', node_id: 'rpc-a', peer_id: 'peer-a' },
        { url: 'https://rpc-b.evechain.net', operator_id: 'operator-b', node_id: 'rpc-b', peer_id: 'peer-b' }
      ],
      bootstrap_peers: [peerA, peerB], signatures: []
    };
    const result = await manager.installManifest(JSON.stringify(nextManifest));
    assert.equal(result.installed, true);
    assert.equal(result.providerApproved, false);
    assert.equal(result.manifestHash, 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd');
    assert.equal(result.sequence, 2);
    assert.equal(manager.state.manifestApproved, false);
    assert.equal(manager.state.manifestSequence, 2);
    assert.equal(manager.state.networkManifestPath, path.join(nodePath, 'network-manifest.json'));
  });
});

test('rejects a signed manifest that skips or breaks the persisted sequence chain', async () => {
  await withCanonicalFiles(async ({ directory, genesisPath, manifestPath }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    const nodePath = path.join(directory, 'node');
    await fs.mkdir(nodePath);
    manager.state = {
      operatorId: 'my-operator', nodeId: 'local-node', peerId: 'local-peer',
      publicApiUrl: 'https://rpc-local.evechain.net', genesisPath,
      genesisCommitment: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      networkId: 'evechain-beta', nodePath, networkManifestPath: manifestPath,
      manifestHash: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      manifestSequence: 1, manifestApproved: false,
      bootstrapPeers: [peerA, peerB], desiredRunning: false
    };
    const wrong = {
      manifest_version: 2, profile: 'BETA', network_id: 'evechain-beta',
      genesis_commitment: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      protocol_version: 'vector-network/2.0.0', signer_epoch: 1,
      signer_set_hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      quorum_threshold_bps: 6667, sequence: 3,
      previous_manifest_hash: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      issued_at_ms: 1, expires_at_ms: 4102444800000,
      rpc_endpoints: [
        { url: 'https://rpc-a.evechain.net', operator_id: 'operator-a', node_id: 'rpc-a', peer_id: 'peer-a' },
        { url: 'https://rpc-b.evechain.net', operator_id: 'operator-b', node_id: 'rpc-b', peer_id: 'peer-b' }
      ],
      bootstrap_peers: [peerA, peerB], signatures: []
    };
    await assert.rejects(() => manager.installManifest(JSON.stringify(wrong)), /sequence by one/);
  });
});
