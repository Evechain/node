const GENERIC_PROVIDER_WORDS = new Set([
  "cloud", "vps", "server", "compute", "free", "trial", "plan", "virtual",
  "machine", "instance", "hosting", "service", "services", "linux", "windows",
  "provider", "credit", "promotional", "offer"
]);

function normalize(value) {
  return String(value || "")
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/can't/g, "cannot")
    .replace(/n't\b/g, " not")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function compact(value, limit = 230) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  const sentence = text.slice(0, limit);
  const boundary = sentence.lastIndexOf(". ");
  return boundary > 100 ? sentence.slice(0, boundary + 1) : sentence.trimEnd() + "…";
}

function providerMatchesQuery(entry, query) {
  const words = new Set(normalize(query).split(" ").filter(Boolean));
  const identifiers = [entry.name, entry.providerId, entry.id]
    .flatMap(value => normalize(value).split(" "))
    .filter(word => word.length >= 3 && !GENERIC_PROVIDER_WORDS.has(word));
  return identifiers.some(word => words.has(word));
}

function getDirectProvider(matches, catalog, query) {
  const matchedEntries = matches.map(item => item.catalogEntry).filter(Boolean);
  const orderedCatalog = [
    ...matchedEntries,
    ...catalog.filter(entry => !matchedEntries.includes(entry))
  ];
  return orderedCatalog.find(entry => providerMatchesQuery(entry, query)) || null;
}

function requirementFor(entry) {
  const sentences = String(entry.terms || entry.caveat || "")
    .split(/(?<=[.!?])\s+/)
    .map(sentence => sentence.trim())
    .filter(Boolean);
  return sentences.find(sentence => !/^(no (payment )?card|no card or payment)\b/i.test(sentence)) || sentences[0] || "";
}

function providerSummary(entry) {
  const details = [];
  const requirement = requirementFor(entry);
  if (requirement) details.push("Signup and access: " + compact(requirement, 220));
  if (entry.caveat) details.push("Important: " + compact(entry.caveat, 220));
  return {
    title: entry.name,
    body: compact([entry.summary, entry.specs].filter(Boolean).join(" "), 360),
    details: details.slice(0, 2)
  };
}

/**
 * Creates a deterministic summary from the local workspace index and provider catalogue.
 * It does not call a model or infer missing offer terms.
 *
 * @param {string} query
 * @param {Array<{title: string, category?: string, description?: string, catalogEntry?: object}>} matches
 * @param {Array<object>} catalog
 * @returns {{title: string, body: string, details: string[]}}
 */
export function buildIntelligenceSummary(query, matches = [], catalog = []) {
  const cleanQuery = String(query || "").trim();
  const normalizedQuery = normalize(cleanQuery);
  const hasNoCardIntent =
    /\bno (?:(?:credit|debit|bank|payment) )?card\b/.test(normalizedQuery) ||
    /\bwithout (?:a )?(?:(?:credit|debit|bank|payment) )?card\b/.test(normalizedQuery) ||
    /\bcardless\b/.test(normalizedQuery) ||
    /\bno payment method\b/.test(normalizedQuery) ||
    /\bwithout (?:a )?payment method\b/.test(normalizedQuery);
  const hasTrialIntent = /\btrials?\b|\bpromotional credits?\b|\bintroductory\b/.test(normalizedQuery);
  const hasFreeServerIntent =
    /\bfree\b/.test(normalizedQuery) &&
    (/\bvps\b|\bserver\b|\bvm\b|\bvirtual machine\b|\bcompute\b|\bhosting\b|\bnode\b/.test(normalizedQuery));

  const directProvider = getDirectProvider(matches, catalog, cleanQuery);
  if (directProvider && (
    hasNoCardIntent ||
    hasTrialIntent ||
    hasFreeServerIntent ||
    matches[0]?.catalogEntry === directProvider
  )) {
    return providerSummary(directProvider);
  }

  if (!hasTrialIntent && (hasNoCardIntent || hasFreeServerIntent)) {
    const noCardOffers = catalog.filter(entry => entry.group === "no-card");
    if (!noCardOffers.length) {
      return {
        title: "No connected no-card VPS is listed",
        body: "The providers Evechain can connect to do not currently include a verified no-card VPS offer. You can still connect a supported provider to inspect its account-specific server plans; signup, billing and offer eligibility are handled by that provider.",
        details: []
      };
    }
    const persistent = noCardOffers.filter(entry =>
      /\bvps\b|\bkvm\b|\bpersistent\b/i.test(String(entry.kind || "") + " " + String(entry.summary || "")) &&
      !/\btemporary\b|\bmanaged\b/i.test(String(entry.kind || "") + " " + String(entry.summary || ""))
    );
    const temporary = noCardOffers.find(entry => /\btemporary\b/i.test(String(entry.kind || "") + " " + String(entry.summary || "")));
    const managed = noCardOffers.find(entry => /\bmanaged\b/i.test(String(entry.kind || "") + " " + String(entry.summary || "")));
    const details = persistent.slice(0, 2).map(entry => {
      const needs = requirementFor(entry);
      return compact(entry.name + " — " + entry.specs + (needs ? ". " + needs : ""), 245);
    });
    if (temporary || managed) {
      const railway = [temporary, managed].filter(Boolean);
      details.push("Railway has a temporary Linux VM and a managed app plan; neither is an always-on root VPS.");
    }
    return {
      title: "No-card server options, with important differences",
      body: "The catalogue lists " + noCardOffers.length +
        " no-card offers. " + persistent.length +
        " are persistent VPS-style options; temporary development VMs and managed app services are not equivalent to a continuously running root server.",
      details
    };
  }

  if (hasTrialIntent) {
    const trials = catalog.filter(entry => entry.group === "trial");
    if (!trials.length) {
      return {
        title: "No connected-provider trial is listed",
        body: "The providers currently supported by Evechain do not have a verified trial offer in this directory. You can still connect a supported cloud account to inspect its live regions and server plans; check promotional eligibility directly with the provider.",
        details: []
      };
    }
    const nonAws = trials.filter(entry => entry.providerId !== "aws");
    const aws = trials.find(entry => entry.providerId === "aws");
    const details = [];
    if (nonAws.length) {
      details.push("Check payment verification for: " + nonAws.map(entry => entry.name).join(", ") + ".");
    }
    if (aws) details.push("AWS: " + compact(aws.specs + ". " + aws.terms, 230));
    return {
      title: "Trial credits and free allowances are different",
      body: "The directory lists " + trials.length +
        " introductory compute offers. Requirements vary by provider; most of the non-AWS offers list payment-method or card verification, while AWS says most new customers can sign up without a payment method but may still be asked for one.",
      details
    };
  }

  if (!matches.length) {
    return {
      title: "No indexed match yet",
      body: "I could not find a matching workspace page or provider entry for “" + cleanQuery +
        "”. Try a supported provider name, “VPS provider connections”, “network status” or “node console”.",
      details: []
    };
  }

  const top = matches[0];
  if (top.catalogEntry) return providerSummary(top.catalogEntry);

  const providerCount = matches.filter(item => item.catalogEntry).length;
  const workspaceCount = matches.length - providerCount;
  if (providerCount && workspaceCount) {
    const firstProvider = matches.find(item => item.catalogEntry)?.catalogEntry;
    return {
      title: "Related workspace and provider results",
      body: "I found " + providerCount + " provider entries and " + workspaceCount +
        " workspace destinations. The closest provider match is " + firstProvider.name +
        ": " + compact(firstProvider.summary, 170),
      details: [compact(firstProvider.specs + (firstProvider.caveat ? ". " + firstProvider.caveat : ""), 230)]
    };
  }

  return {
    title: top.title,
    body: compact(top.description || "This is the closest matching destination in your Evechain workspace.", 330),
    details: ["Open " + top.title + " to review the related workspace information."]
  };
}
