import test from "node:test";
import assert from "node:assert/strict";
import { betaBootstrapReady, betaBootstrapStatus } from "../lib/deployment-runtime.mjs";

const valid = {
  EVECHAIN_BETA_NETWORK_ID: "evechain-beta",
  EVECHAIN_BETA_GENESIS_URL: "https://artifacts.evechain.org/beta/genesis.json",
  EVECHAIN_BETA_GENESIS_COMMITMENT: "a".repeat(64),
  EVECHAIN_BETA_MANIFEST_URL: "https://artifacts.evechain.org/beta/network-manifest.json",
  EVECHAIN_BETA_MANIFEST_HASH: "b".repeat(64),
  EVECHAIN_BETA_MANIFEST_SEQUENCE: "1",
  EVECHAIN_CORE_COMMIT: "8ecbb32628cb4b69abbff043da7a252e528210e5",
  EVECHAIN_NODE_AGENT_COMMIT: "10534eb4b2072b9443c070ffd269b3c88b6da921"
};

test("the capability report names missing Beta trust inputs without exposing their values", () => {
  const status = betaBootstrapStatus({});
  assert.equal(status.ready, false);
  assert.deepEqual(status.missing, [
    "EVECHAIN_BETA_NETWORK_ID",
    "EVECHAIN_BETA_GENESIS_URL",
    "EVECHAIN_BETA_GENESIS_COMMITMENT",
    "EVECHAIN_BETA_MANIFEST_URL",
    "EVECHAIN_BETA_MANIFEST_HASH",
    "EVECHAIN_BETA_MANIFEST_SEQUENCE"
  ]);
  assert.equal(status.checks.some(check => "value" in check), false);
});

test("Beta activation requires the independent genesis and signed-manifest pins", () => {
  assert.equal(betaBootstrapReady(valid), true);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_HASH: "" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_SEQUENCE: "0" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_URL: "http://artifacts.evechain.org/manifest.json" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_GENESIS_URL: "https://127.0.0.1/genesis.json" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_BETA_MANIFEST_URL: "https://localhost/manifest.json" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_CORE_COMMIT: "c77bd134df87e6770772377771905f41d591f9d9" }), false);
  assert.equal(betaBootstrapReady({ ...valid, EVECHAIN_NODE_AGENT_COMMIT: "40b10564cc4c7adc2b1cf0a41a1a73dee731d876" }), false);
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
