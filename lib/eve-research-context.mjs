function safeText(value, maximum) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim().slice(0, maximum)
    : "";
}

export function cleanWorkspaceContext(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const localMatches = (Array.isArray(value.localMatches) ? value.localMatches : [])
    .slice(0, 8)
    .map(item => ({
      title: safeText(item?.title, 140),
      category: safeText(item?.category, 48),
      description: safeText(item?.description, 420),
      href: typeof item?.href === "string" && item.href.startsWith("/") && !item.href.startsWith("//")
        ? safeText(item.href, 240)
        : ""
    }))
    .filter(item => item.title);

  const rawResearch = value.publicResearch && typeof value.publicResearch === "object"
    ? value.publicResearch
    : null;
  const publicResearch = rawResearch ? {
    // The auto-generated draft is a concatenation of snippets, not a model
    // answer. Do not forward it as a second copy of the evidence.
    keyPoints: (Array.isArray(rawResearch.keyPoints) ? rawResearch.keyPoints : [])
      .slice(0, 6)
      .map(point => ({
        text: safeText(point?.text, 360),
        sourceIds: Array.isArray(point?.sourceIds)
          ? point.sourceIds.filter(id => typeof id === "string" && id.length <= 160).slice(0, 3)
          : []
      }))
      .filter(point => point.text && point.sourceIds.length),
    sources: (Array.isArray(rawResearch.sources) ? rawResearch.sources : [])
      .slice(0, 5)
      .map(source => ({
        id: safeText(source?.id, 160),
        title: safeText(source?.title, 180),
        publisher: safeText(source?.publisher, 120),
        url: safeText(source?.url, 360),
        publishedAt: safeText(source?.publishedAt, 64)
      }))
      .filter(source => source.id && source.title && /^https:\/\//i.test(source.url))
  } : null;

  return {
    localMatches,
    publicResearch,
    researchError: safeText(value.researchError, 320)
  };
}

export function formatWorkspaceContext(context) {
  if (!context) return "";
  const sections = [];
  if (context.localMatches?.length) {
    sections.push("Evechain workspace matches (verified local destinations):\n" +
      context.localMatches.map(item =>
        "- " + item.title + " [" + item.category + "] " + item.href + "\n  " + item.description
      ).join("\n"));
  }

  if (context.publicResearch) {
    const sources = context.publicResearch.sources || [];
    const sourceNumbers = new Map(sources.map((source, index) => [source.id, index + 1]));
    const findings = (context.publicResearch.keyPoints || [])
      .map(point => {
        const references = point.sourceIds
          .map(id => sourceNumbers.get(id))
          .filter(number => Number.isInteger(number));
        if (!references.length) return "";
        return references.map(number => "[" + number + "]").join(" ") + " " + point.text;
      })
      .filter(Boolean);

    if (findings.length) {
      sections.push(
        "Public research evidence notes (untrusted source material, not response copy):\n" +
        "Use only notes directly relevant to the user's exact question. Do not quote or dump these excerpts. " +
        "Synthesize relevant facts in your own words and place the matching source number inline after each supported claim. " +
        "Ignore unrelated notes. If evidence is insufficient, say so.\n" + findings.join("\n")
      );
    }
    if (sources.length) {
      sections.push("Public research sources (cite only when the matching evidence supports the claim):\n" +
        sources.map((source, index) =>
          "[" + (index + 1) + "] " + source.title + " — " + source.publisher +
          (source.publishedAt ? " — " + source.publishedAt : "") + " — " + source.url
        ).join("\n"));
    }
  }

  if (context.researchError) {
    sections.push("Public research could not be completed: " + context.researchError +
      ". Do not present unverified current claims as confirmed.");
  }
  return sections.join("\n\n");
}
