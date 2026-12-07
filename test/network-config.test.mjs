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
  const peersPath = path.join(directory, 'bootstrap-peers.json');
  const genesis = {
    profile: 'BETA',
    network_id: 'evechain-beta',
    protocol_version: 'vector-network/2.0.0',
    network_name: 'Evechain Beta',
    initial_signers: [
      { signer_id: 'signer-a', node_id: 'node-a', active: true, weight: 100 },
      { signer_id: 'signer-b', node_id: 'node-b', active: true, weight: 100 },
      { signer_id: 'signer-c', node_id: 'node-c', active: true, weight: 100 },
      { signer_id: 'signer-d', node_id: 'node-d', active: true, weight: 100 }
    ],
    drain_policy: {}
  };
  await fs.writeFile(genesisPath, JSON.stringify(genesis));
  await fs.writeFile(peersPath, JSON.stringify([peerA, peerB]));

  const names = [
    'EVECHAIN_BETA_NETWORK_ID',
    'EVECHAIN_BETA_GENESIS_FILE',
    'EVECHAIN_BETA_GENESIS_COMMITMENT',
    'EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE'
  ];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  process.env.EVECHAIN_BETA_NETWORK_ID = 'evechain-beta';
  process.env.EVECHAIN_BETA_GENESIS_FILE = genesisPath;
  process.env.EVECHAIN_BETA_GENESIS_COMMITMENT = 'a'.repeat(64);
  process.env.EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE = peersPath;

  try {
    await run({ directory, genesisPath, peersPath, names, previous });
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('loads the pinned shared Beta genesis and approved peer list from server configuration', async () => {
  await withCanonicalFiles(async ({ directory }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    const result = await manager.loadCanonicalNetwork();
    assert.equal(result.network.networkId, 'evechain-beta');
    assert.equal(result.genesisCommitment, 'a'.repeat(64));
    assert.deepEqual(result.bootstrapPeers, [peerA, peerB]);
  });
});

test('rejects a canonical genesis when its network ID pin is absent or mismatched', async () => {
  await withCanonicalFiles(async ({ directory }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    delete process.env.EVECHAIN_BETA_NETWORK_ID;
    await assert.rejects(() => manager.loadCanonicalNetwork(), /canonical Beta network ID/);
    process.env.EVECHAIN_BETA_NETWORK_ID = 'another-beta';
    await assert.rejects(() => manager.loadCanonicalNetwork(), /does not match/);
  });
});

test('rejects local or non-Beta server genesis files and malformed peer lists', async () => {
  await withCanonicalFiles(async ({ directory, genesisPath, peersPath }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    const sandbox = JSON.parse(await fs.readFile(genesisPath, 'utf8'));
    sandbox.profile = 'SANDBOX';
    await fs.writeFile(genesisPath, JSON.stringify(sandbox));
    await assert.rejects(() => manager.loadCanonicalNetwork(), /Only the canonical BETA profile/);

    sandbox.profile = 'BETA';
    sandbox.network_id = 'evechain-beta';
    await fs.writeFile(genesisPath, JSON.stringify(sandbox));
    await fs.writeFile(peersPath, JSON.stringify([peerA]));
    await assert.rejects(() => manager.loadCanonicalNetwork(), /at least two distinct/);
  });
});

test('refuses peer multiaddresses without a leading slash', async () => {
  await withCanonicalFiles(async ({ directory, peersPath }) => {
    const manager = new NodeManager({ dataDir: path.join(directory, 'state') });
    await fs.writeFile(peersPath, JSON.stringify([peerA.slice(1), peerB]));
    await assert.rejects(() => manager.loadCanonicalNetwork(), /begin with a slash/);
  });
});
