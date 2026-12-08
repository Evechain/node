import test from "node:test";
import assert from "node:assert/strict";
import { recommendVpsPlan } from "../lib/vps-recommendations.mjs";

test("recommends the strongest capacity-to-price balance within a provider catalogue", () => {
  const plans = [
    { id: "small", vcpus: 1, memoryMb: 2048, diskGb: 40, priceMonthly: 12 },
    { id: "balanced", vcpus: 2, memoryMb: 4096, diskGb: 80, priceMonthly: 20 },
    { id: "large", vcpus: 4, memoryMb: 8192, diskGb: 160, priceMonthly: 48 }
  ];
  assert.equal(recommendVpsPlan(plans)?.id, "large");
});

test("does not recommend plans without monthly pricing", () => {
  const plans = [
    { id: "upcloud", vcpus: 2, memoryMb: 4096, diskGb: 80, priceMonthly: null },
    { id: "scaleway", vcpus: 4, memoryMb: 8192, diskGb: 160 }
  ];
  assert.equal(recommendVpsPlan(plans), null);
});

test("does not treat an unknown or zero price as free", () => {
  assert.equal(recommendVpsPlan([
    { id: "unknown", vcpus: 2, memoryMb: 4096, diskGb: 80 },
    { id: "zero", vcpus: 8, memoryMb: 32768, diskGb: 500, priceMonthly: 0 }
  ]), null);
});

test("handles formatted prices and leaves provider data unchanged", () => {
  const plans = [
    { id: "alpha", vcpus: 2, memoryGb: 4, diskGb: 80, priceMonthly: "$19.00" },
    { id: "beta", vcpus: 2, memoryGb: 8, diskGb: 100, priceMonthly: "$29.00" }
  ];
  const before = structuredClone(plans);
  const result = recommendVpsPlan(plans);
  assert.ok(["alpha", "beta"].includes(result?.id));
  assert.deepEqual(plans, before);
});
