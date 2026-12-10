import test from "node:test";
import assert from "node:assert/strict";
import { betaBootstrapReady } from "../lib/deployment-runtime.mjs";

const valid = {
  EVECHAIN_BETA_NETWORK_ID: "evechain-beta",
  EVECHAIN_BETA_GENESIS_URL: "https://artifacts.evechain.org/beta/genesis.json",
  EVECHAIN_BETA_GENESIS_COMMITMENT: "a".repeat(64),
  EVECHAIN_BETA_MANIFEST_URL: "https://artifacts.evechain.org/beta/network-manifest.json",
  EVECHAIN_BETA_MANIFEST_HASH: "b".repeat(64),
  EVECHAIN_BETA_MANIFEST_SEQUENCE: "1",
  EVECHAIN_CORE_COMMIT: "c".repeat(40),
  EVECHAIN_NODE_AGENT_COMMIT: "d".repeat(40)
};

test("Beta activation requires the independent genesis and signed-manifest pins", () => {
  assert.equal(betaBootstrapReady(valid), true);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_HASH: "" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_SEQUENCE: "0" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_URL: "http://artifacts.evechain.org/manifest.json" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_GENESIS_URL: "https://127.0.0.1/genesis.json" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_URL: "https://localhost/manifest.json" }), false);
});

test("legacy unsigned bootstrap peer settings cannot enable Beta activation", () => {
  const legacy = {
    ...valid,
    EVECHAIN_BETA_MANIFEST_HASH: undefined,
    EVECHAIN_BETA_MANIFEST_SEQUENCE: undefined,
    EVECHAIN_BETA_MANIFEST_URL: undefined,
    EVECHAIN_BETA_BOOTSTRAP_PEERS: JSON.stringify([
      "/dns4/seed-a.evechain.net/tcp/9000/p2p/QmYwAPJzv5CZsnAzt8auVTLV7E4g6C3zG5C7P4uR7JX9f1",
      "/dns4/seed-b.evechain.net/tcp/9000/p2p/QmYwAPJzv5CZsnAzt8auVTLV7E4g6C3zG5C7P4uR7JX9f2"
    ])
  };
  assert.equal(betaBootstrapReady(legacy), false);
});
