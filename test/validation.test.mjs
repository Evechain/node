import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateOperatorId, validatePublicHost, validateHttpsUrl, validatePort,
  validateBootstrapPeer, validateBootstrapPeers, validateGenesisDocument,
  validateCreateRequest
} from '../lib/validation.mjs';

const peerA = '/dns4/seed-a.evechain.network/tcp/9000/p2p/QmYwAPJzv5CZsnAzt8auVTLV7E4g6C3zG5C7P4uR7JX9f1';
const peerB = '/dns4/seed-b.evechain.network/tcp/9000/p2p/QmYwAPJzv5CZsnAzt8auVTLV7E4g6C3zG5C7P4uR7JX9f2';
const genesis = {
  profile: 'BETA',
  network_id: 'evechain-beta',
  protocol_version: 'vector-network/2.0.0',
  network_name: 'Evechain Beta',
  initial_signers: [
    { node_id: 'node-a', active: true, weight: 100 },
    { node_id: 'node-b', active: true, weight: 100 },
    { node_id: 'node-c', active: true, weight: 100 },
    { node_id: 'node-d', active: true, weight: 100 }
  ],
  drain_policy: {}
};

test('accepts a normal operator id', () => {
  assert.equal(validateOperatorId('operator-west-01'), 'operator-west-01');
});
test('rejects local lab operator identity', () => {
  assert.throws(() => validateOperatorId('local-provisioning-lab'));
});
test('requires public DNS hostnames', () => {
  assert.equal(validatePublicHost('rpc.evechain.network'), 'rpc.evechain.network');
  assert.throws(() => validatePublicHost('localhost'));
  assert.throws(() => validatePublicHost('192.168.1.8'));
  assert.throws(() => validatePublicHost('100.64.0.1'));
  assert.throws(() => validatePublicHost('198.18.0.1'));
  assert.throws(() => validatePublicHost('203.0.113.10'));
});
test('requires an HTTPS origin', () => {
  assert.equal(validateHttpsUrl('https://rpc.evechain.network'), 'https://rpc.evechain.network');
  assert.throws(() => validateHttpsUrl('http://rpc.evechain.network'));
  assert.throws(() => validateHttpsUrl('https://rpc.evechain.network/api'));
});
test('validates public bootstrap addresses and requires two distinct peers', () => {
  assert.equal(validateBootstrapPeer(peerA), peerA);
  assert.deepEqual(validateBootstrapPeers([peerA, peerB]), [peerA, peerB]);
  assert.throws(() => validateBootstrapPeers([peerA]));
  assert.throws(() => validateBootstrapPeers([peerA, peerA]));
  assert.throws(() => validateBootstrapPeer('/ip4/127.0.0.1/tcp/9000/p2p/QmYwAPJzv5CZsnAzt8auVTLV7E4g6C3zG5C7P4uR7JX9f1'));
  assert.throws(() => validateBootstrapPeer(peerA + '/'));
  assert.throws(() => validateBootstrapPeer(peerA.replace('/tcp/', '//tcp/')));
});
test('validates a shared Beta genesis shape', () => {
  assert.equal(validateGenesisDocument(genesis).networkId, 'evechain-beta');
  assert.throws(() => validateGenesisDocument({ ...genesis, profile: 'SANDBOX' }));
  assert.throws(() => validateGenesisDocument({ ...genesis, initial_signers: genesis.initial_signers.slice(0, 3) }));
  assert.throws(() => validateGenesisDocument({ ...genesis, network_id: 'evechain-beta-local-lab' }));
});
test('validates all create-node inputs before filesystem operations', () => {
  const request = validateCreateRequest({
    operatorId: 'operator-west',
    nodeName: 'West RPC',
    publicHost: 'node-west.evechain.network',
    publicApiUrl: 'https://rpc-west.evechain.network',
    p2pPort: 9000, apiPort: 8080,
    bootstrapPeers: [peerA, peerB],
    passphrase: 'a sufficiently long operator passphrase',
    genesisJson: JSON.stringify(genesis)
  });
  assert.equal(request.network.networkId, 'evechain-beta');
  assert.equal(request.publicApiUrl, 'https://rpc-west.evechain.network');
  assert.throws(() => validateCreateRequest({ ...request, passphrase: 'short' }));
});
test('rejects privileged ports and unsafe HTTPS origins', () => {
  assert.throws(() => validatePort(443, 'P2P port'));
  assert.throws(() => validateHttpsUrl('https://user:secret@rpc.evechain.network'));
});
