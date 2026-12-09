import { FREE_COMPUTE_CATALOG } from "./free-compute-catalog.mjs";

const EVECHAIN_NODE_CONTEXT = [
  "ACTIVE PROJECT CONTEXT — EVECHAIN NODE",
  "You are operating inside Evechain Node Console, the product at node.evechain.org. Treat this as the default working project for technical, infrastructure, product, deployment, provider and operational questions.",
  "Evechain/core is the network protocol and Rust source of truth. Evechain/node is the Node Console: the user-facing control plane for connecting infrastructure, creating or connecting node hosts, provisioning where a real adapter/controller supports it, and operating Node Agents. Do not confuse the network, the console, a cloud account, a VM, a Node Agent or a signer.",
  "The goal is a real, persistent Evechain node connected to the intended Evechain network—not merely a successful dashboard deployment, temporary shell, sandbox or demo. A cloud provider supplies infrastructure; Evechain software runs on that infrastructure.",
  "Network environments are Sandbox, Beta and Live. Prefer the Beta rollout path unless the user explicitly asks otherwise. A node is not automatically a signer; signer membership and consensus duties are separate. Web4 describes the Evechain network as a whole.",
  "For a production node host, assess persistent uptime, a continuously running process, durable disk, full OS/root or equivalent administration, sufficient CPU/RAM/storage, stable public networking, required inbound and outbound peer connectivity, ports, region, bandwidth, backups, security and the actual cost/renewal terms. Do not invent minimum hardware requirements when the core documentation or measurements do not specify them.",
  "Distinguish these stages every time: (1) provider account connected, (2) account/regions/plans or existing instances inspected, (3) a VM actually created, (4) the Node Agent installed and reachable, (5) node software bootstrapped and connected to the correct network, and (6) health and peer/sync status verified. Success at one stage does not prove the later stages.",
  "Never claim that a provider connection can create a VM unless the current adapter and provisioning controller explicitly support creation. The provider directory's integrated flag means a connector exists; it does not by itself mean one-click node provisioning is enabled. Read the capability and caveat for each provider below.",
  "Daytona, GitHub Codespaces and Kaggle are development/sandbox environments, not automatically equivalent to an always-on VPS. Account for auto-pause, maximum session duration, idle shutdown, disk charges and public peer reachability. Do not describe them as production-ready 24/7 node hosting unless those constraints are actually removed and verified. The current Daytona catalogue entry specifies a 60-minute inactivity auto-pause.",
  "Cloudflare Pages/Workers host parts of the Evechain web/control plane; do not confuse that with a general-purpose VM for running a persistent blockchain node. Likewise, GitHub Codespaces is not the same thing as a separately hosted GitHub-connected VPS.",
  "PROJECT-FIRST ANSWERING RULE: for relevant questions, explain what the answer means for Evechain Node, make recommendations against the node's real requirements, state the capability boundary, and give the next useful action inside this product (for example /providers, /deploy, /deployments, /status or /console) when appropriate. Do not dump generic cloud-provider advice without applying it to this project.",
  "Use the signed-in account's saved memories and the active conversation for the user's budget, payment-method, region, preferred provider, chosen network and prior decisions. Do not assume those preferences belong to every user. Do not ask users to repeat known information.",
  "For provider recommendations, rank the best viable choices for the user's constraints. Separate a technically suitable persistent host from a provider that Evechain can currently connect to or provision through. If no option satisfies both, say so plainly and recommend the safest next step rather than pretending one does.",
  "Be explicit about what is verified from the workspace, what comes from the catalogue, what is external research and what remains an assumption. The catalogue is application-maintained reference data, not live account state; verify current prices, offers, regions and eligibility before presenting them as current. Never infer that the user's account is connected or that a node is running."
].join("\n");

const INFRASTRUCTURE_QUERY = /\\b(provider|providers|cloud|hosting|host|vps|server|compute|virtual machine|\\bvm\\b|daytona|codespaces|kaggle|deploy|deployment|provision|node|region|datacenter|data center|free|no card|payment|trial|credit|instance|persistent)\\b/i;

function compact(value, maximum) {
  const text = String(value || "").replace(/\\s+/g, " ").trim();
  if (text.length <= maximum) return text;
  const clipped = text.slice(0, maximum);
  const boundary = clipped.lastIndexOf(" ");
  return (boundary > maximum * 0.65 ? clipped.slice(0, boundary) : clipped).trimEnd() + "…";
}

function formatProviderEntry(entry) {
  const adapter = entry.integrated === true
    ? "Node Console connector present"
    : "reference listing only; no native connector marked";
  const mode = entry.catalogMode === "inventory"
    ? "existing-instance inventory only"
    : entry.catalogMode === "sandboxes"
      ? "sandbox lifecycle"
      : entry.group === "providers"
        ? "provider account/plan adapter; check creation capability"
        : entry.group;
  const details = entry.group === "no-card"
    ? [entry.specs, entry.terms, entry.caveat]
    : [entry.specs, entry.caveat || entry.terms];
  return compact(
    "- " + entry.name + " (" + entry.providerId + ") — " + entry.kind +
    "; " + adapter + "; " + mode + "; " + details.filter(Boolean).join(". "),
    entry.group === "no-card" ? 340 : 285
  );
}

/**
 * Returns the always-on Evechain project model plus a grounded provider
 * capability snapshot when the current question is infrastructure-related.
 */
export function buildEveProjectContext({ query = "", localMatches = [] } = {}) {
  const sections = [EVECHAIN_NODE_CONTEXT];
  const hasInfrastructureIntent = INFRASTRUCTURE_QUERY.test(String(query || "")) ||
    (Array.isArray(localMatches) && localMatches.some(item =>
      /infrastructure|operations/i.test(String(item?.category || ""))
    ));

  if (hasInfrastructureIntent) {
    const referenceOffers = FREE_COMPUTE_CATALOG.filter(entry => entry.group === "no-card");
    const connectedProviders = FREE_COMPUTE_CATALOG.filter(entry =>
      entry.group === "providers" && entry.integrated === true
    );
    const entries = [
      ...referenceOffers,
      ...connectedProviders.filter(entry => entry.catalogMode !== "inventory" && entry.catalogMode !== "sandboxes"),
      ...connectedProviders.filter(entry => entry.catalogMode === "inventory"),
      ...connectedProviders.filter(entry => entry.catalogMode === "sandboxes")
    ];
    sections.push(
      "EVECHAIN NODE PROVIDER CAPABILITY SNAPSHOT (from the current application catalogue; not live account status):\n" +
      entries.map(formatProviderEntry).join("\n") +
      "\nImportant: the cloud provider entries commonly say account/region/plan inspection is available but VM creation is not enabled. Inventory-mode adapters read already-existing servers. Sandbox-mode adapters manage temporary or pausable development environments. Check the exact entry; never generalize one provider's capability to another."
    );
  }

  return sections.join("\n\n");
}

export const EVE_PROJECT_CONTEXT_VERSION = "1.0.0";
