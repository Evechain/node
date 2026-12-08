function numberFrom(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const normalized = value.replace(/,/g, "");
  const match = normalized.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function monthlyPrice(plan) {
  const value = plan?.priceMonthly;
  if (value && typeof value === "object") return numberFrom(value.gross ?? value.net ?? value.amount);
  return numberFrom(value);
}

function memoryInGb(plan) {
  if (typeof plan?.memoryGb === "number" && plan.memoryGb > 0) return plan.memoryGb;
  if (typeof plan?.memoryMb === "number" && plan.memoryMb > 0) return plan.memoryMb / 1024;
  return null;
}

/**
 * Recommends the best-value plan within one provider's live catalogue.
 * Plans with missing monthly price or incomplete capacity data are excluded.
 * This is a relative comparison, not a guarantee of workload suitability.
 */
export function recommendVpsPlan(plans) {
  if (!Array.isArray(plans)) return null;
  const candidates = plans.map((plan, index) => {
    const cpu = numberFrom(plan?.vcpus);
    const memory = memoryInGb(plan);
    const disk = numberFrom(plan?.diskGb);
    const price = monthlyPrice(plan);
    if (!plan?.id || !cpu || !memory || !disk || !price || cpu <= 0 || memory <= 0 || disk <= 0 || price <= 0) return null;
    const capacity = Math.log1p(cpu) + 1.25 * Math.log1p(memory) + 0.35 * Math.log1p(disk);
    return { id: String(plan.id), valueScore: capacity / Math.log1p(price), index };
  }).filter(Boolean);

  if (!candidates.length) return null;
  candidates.sort((left, right) => right.valueScore - left.valueScore || left.index - right.index);
  return {
    id: candidates[0].id,
    reason: "Best balance of listed capacity and monthly price within this provider catalogue."
  };
}
