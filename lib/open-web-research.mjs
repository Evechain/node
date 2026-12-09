const USER_AGENT = "EvechainResearchBot/1.0 (+https://evechain.org)";
const MAX_QUERY_LENGTH = 220;
const MAX_FEED_BYTES = 550_000;
const MAX_PAGE_BYTES = 420_000;
const MAX_FEED_ITEMS = 24;
const MAX_RESULTS = 5;

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could",
  "did", "do", "does", "for", "from", "give", "has", "have", "how", "i",
  "if", "in", "into", "is", "it", "its", "me", "my", "of", "on", "or",
  "our", "please", "show", "tell", "that", "the", "their", "them", "there",
  "these", "this", "to", "was", "we", "what", "when", "where", "which",
  "who", "why", "will", "with", "would", "you", "your"
]);

// Public syndication feeds: each host is checked against robots.txt before use.
const PUBLIC_FEEDS = [
  { id: "cloudflare-blog", publisher: "Cloudflare Blog", url: "https://blog.cloudflare.com/rss", host: "blog.cloudflare.com" },
  { id: "github-blog", publisher: "GitHub Blog", url: "https://github.blog/feed/", host: "github.blog" },
  { id: "rust-blog", publisher: "Rust Blog", url: "https://blog.rust-lang.org/feed.xml", host: "blog.rust-lang.org" },
  { id: "aws-whats-new", publisher: "AWS What's New", url: "https://aws.amazon.com/new/feed/", host: "aws.amazon.com" },
  { id: "nasa-news", publisher: "NASA News", url: "https://www.nasa.gov/feed/", host: "www.nasa.gov" },
  { id: "evechain-core", publisher: "Evechain Core repository", url: "https://github.com/Evechain/core/commits/main.atom", host: "github.com" }
];

// Published sitemaps extend discovery beyond recent feed entries.
const PUBLIC_SITEMAPS = [
  { id: "cloudflare-docs", publisher: "Cloudflare Developer Documentation", url: "https://developers.cloudflare.com/sitemap-index.xml", host: "developers.cloudflare.com" },
  { id: "docker-docs", publisher: "Docker Documentation", url: "https://docs.docker.com/sitemap.xml", host: "docs.docker.com" },
  { id: "kubernetes-docs", publisher: "Kubernetes Documentation", url: "https://kubernetes.io/sitemap.xml", host: "kubernetes.io" },
  { id: "github-docs", publisher: "GitHub Documentation", url: "https://docs.github.com/sitemap.xml", host: "docs.github.com" }
];

// Current Evechain architecture profile used to explain how retrieved material relates.
const DIRECT_STACK = [
  { label: "Evechain Core and network", terms: [
    "evechain core", "evechain protocol", "evechain network", "evechain beta",
    "evechain live", "evechain consensus", "node agent", "evechain node",
    "node.evechain.org", "genesis commitment", "bootstrap peers", "signer membership"
  ] },
  { label: "Cloudflare-hosted Node Console", terms: [
    "cloudflare workers", "cloudflare worker", "workers runtime", "workers platform", "cloudflare d1", "opennext", "wrangler deploy",
    "node.evechain.org", "evechain.org"
  ] },
  { label: "Rust core implementation", terms: [
    "rust", "rust language", "rust programming language", "rust compiler", "rust crate"
  ] },
  { label: "Supported VPS provider connections", terms: [
    "digitalocean", "hetzner cloud", "vultr", "akamai cloud", "linode", "upcloud", "scaleway"
  ] },
  { label: "Node Console build and delivery", terms: [
    "github actions", "evechain node repository", "evechain/node"
  ] }
];

const ADJACENT_STACK = [
  { label: "Blockchain networking and consensus", terms: [
    "blockchain", "distributed ledger", "consensus protocol", "validator node",
    "peer to peer", "p2p network", "remote procedure call", "rpc endpoint",
    "genesis block", "transaction finality", "distributed state"
  ] },
  { label: "Cloud compute and node hosting", terms: [
    "cloud computing", "virtual machine", "cloud server", "virtual private server",
    "vps hosting", "bare metal", "container orchestration", "kubernetes",
    "docker container", "linux server", "arm64", "compute instance", "gpu compute"
  ] },
  { label: "Networking and security", terms: [
    "network security", "dns routing", "tls certificate", "ssh access",
    "firewall rules", "ddos protection", "identity management", "oauth",
    "zero trust", "network latency", "load balancing"
  ] },
  { label: "Data and platform operations", terms: [
    "database replication", "distributed database", "object storage",
    "observability", "metrics and logs", "continuous integration",
    "continuous delivery", "ci cd", "backup recovery", "edge caching",
    "api gateway", "service discovery"
  ] }
];

function normalize(value) {
  return String(value || "")
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&amp;/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function stripMarkup(value) {
  return decodeEntities(String(value || "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function readTag(block, names) {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
    const match = String(block || "").match(new RegExp("<" + escaped + "\\b[^>]*>([\\s\\S]*?)<\\/" + escaped + "\\s*>", "i"));
    if (match?.[1]) return stripMarkup(match[1]);
  }
  return "";
}

function safeSourceUrl(value, expectedHost) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.port && url.port !== "443") return null;
    if (url.hostname.toLowerCase() !== String(expectedHost).toLowerCase()) return null;
    if (url.pathname.length > 2_000) return null;
    return url;
  } catch {
    return null;
  }
}

async function readLimitedBody(response, maxBytes) {
  if (!response.body?.getReader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error("The public document exceeded the reading limit.");
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("The public document exceeded the reading limit.");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function downloadText(url, options = {}) {
  const {
    fetchImpl = fetch,
    expectedHost,
    maxBytes = MAX_PAGE_BYTES,
    cacheSeconds = 900,
    accept = "text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.2"
  } = options;
  let current = safeSourceUrl(url, expectedHost);
  if (!current) throw new Error("The source URL is outside the approved publisher host.");
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(current.toString(), { method: "GET" });

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) return { status: 200, text: await cached.text(), cached: true, url: current.toString() };
    } catch {}
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6_000);
  try {
    let response;
    for (let redirects = 0; redirects <= 2; redirects += 1) {
      response = await fetchImpl(current.toString(), {
        method: "GET",
        headers: { "User-Agent": USER_AGENT, "Accept": accept },
        redirect: "manual",
        signal: controller.signal
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers?.get?.("location");
      if (!location || redirects === 2) throw new Error("The publisher returned an unsupported redirect.");
      const next = safeSourceUrl(new URL(location, current).toString(), expectedHost);
      if (!next) throw new Error("The publisher attempted to redirect outside its approved host.");
      current = next;
    }
    const text = response.status === 204 ? "" : await readLimitedBody(response, maxBytes);
    if (response.ok && cache && cacheSeconds > 0) {
      try {
        await cache.put(cacheKey, new Response(text, {
          headers: { "Cache-Control": "public, max-age=" + cacheSeconds, "Content-Type": "text/plain; charset=utf-8" }
        }));
      } catch {}
    }
    return { status: response.status, text, cached: false, url: current.toString() };
  } finally {
    clearTimeout(timeout);
  }
}

function globPatternMatches(pattern, path) {
  if (!pattern) return false;
  const anchored = pattern.endsWith("$");
  const raw = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = raw.replace(/[.+?^$(){}|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + escaped + (anchored ? "$" : "")).test(path);
}

export function parseRobotsTxt(content, userAgent = "EvechainResearchBot") {
  const groups = [];
  let current = null;
  let hasDirective = false;
  let searchAllowed = true;
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (key === "content-signal") {
      const match = value.match(/(?:^|[,;\s])search\s*=\s*(yes|no)/i);
      if (match) searchAllowed = match[1].toLowerCase() !== "no";
      continue;
    }
    if (key === "user-agent") {
      if (!current || hasDirective) {
        current = { agents: [], rules: [], crawlDelay: 0 };
        groups.push(current);
        hasDirective = false;
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      if (value) current.rules.push({ type: key, path: value });
      hasDirective = true;
    } else if (key === "crawl-delay") {
      const delay = Number(value);
      if (Number.isFinite(delay) && delay >= 0) current.crawlDelay = delay;
      hasDirective = true;
    }
  }
  const agent = String(userAgent).toLowerCase();
  const specific = groups.filter(group => group.agents.some(name => name !== "*" && agent.includes(name)));
  const selected = specific.length ? specific : groups.filter(group => group.agents.includes("*"));
  return {
    rules: selected.flatMap(group => group.rules),
    crawlDelay: selected.reduce((max, group) => Math.max(max, group.crawlDelay || 0), 0),
    searchAllowed
  };
}

export function isRobotsAllowed(path, policy) {
  if (!policy?.searchAllowed) return false;
  const matches = (policy.rules || []).filter(rule => globPatternMatches(rule.path, String(path || "/")));
  if (!matches.length) return true;
  matches.sort((left, right) => right.path.replace(/[*$]/g, "").length - left.path.replace(/[*$]/g, "").length);
  const bestLength = matches[0].path.replace(/[*$]/g, "").length;
  const best = matches.filter(rule => rule.path.replace(/[*$]/g, "").length === bestLength);
  return best.some(rule => rule.type === "allow");
}

function queryTerms(query) {
  return normalize(query).split(" ")
    .filter(term => term.length > 1 && !STOP_WORDS.has(term))
    .slice(0, 14);
}

function termMatchesToken(term, token) {
  if (term === token) return true;
  if (term.length < 4) return false;
  if (token === term + "s" || token === term + "es") return true;
  if (term.endsWith("y") && token === term.slice(0, -1) + "ies") return true;
  if (term.endsWith("s") && (token === term.slice(0, -1) || token === term.slice(0, -2))) return true;
  return false;
}

function scoreText(query, ...values) {
  const terms = queryTerms(query);
  if (!terms.length) return 0;
  const text = normalize(values.join(" "));
  if (!text) return 0;
  const tokens = text.split(" ").filter(Boolean);
  const matched = terms.filter(term => tokens.some(token => termMatchesToken(term, token))).length;
  const coverage = matched / terms.length;
  // A multi-word query must match at least two distinct terms and half of its
  // meaningful terms. One incidental word must not pull in an unrelated page.
  if (terms.length > 1 && (matched < 2 || coverage < 0.5)) return 0;
  let score = matched + coverage * 2;
  if (normalize(query).length > 4 && text.includes(normalize(query))) score += 3;
  return score;
}

function extractDate(block) {
  const patterns = [
    /<meta\b[^>]*(?:property|name)=["'](?:article:published_time|datePublished|pubdate|date|dc\.date)["'][^>]*content=["']([^"']+)["'][^>]*>/i,
    /<time\b[^>]*datetime=["']([^"']+)["']/i,
    /<(?:pubDate|published|updated|dc:date)\b[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated|dc:date)>/i
  ];
  for (const pattern of patterns) {
    const match = String(block || "").match(pattern);
    if (match?.[1] && Number.isFinite(Date.parse(decodeEntities(match[1])))) {
      return new Date(decodeEntities(match[1])).toISOString();
    }
  }
  return null;
}

function parseFeedItem(block, type, feed) {
  const title = readTag(block, ["title"]) || "Untitled public update";
  let link = "";
  if (type === "atom") {
    const links = [...block.matchAll(/<link\b([^>]*)\/?\s*>/gi)];
    const selected = links.find(match => !/\brel=["'](?:self|enclosure)["']/i.test(match[1])) || links[0];
    link = selected?.[1]?.match(/\bhref=["']([^"']+)["']/i)?.[1] || "";
  } else {
    link = readTag(block, ["link", "guid"]);
  }
  const safeLink = safeSourceUrl(decodeEntities(link), feed.host);
  if (!safeLink) return null;
  const description = readTag(block, ["content:encoded", "description", "summary", "content"]);
  const published = readTag(block, ["pubDate", "published", "updated", "dc:date", "date"]);
  const publishedAt = published && Number.isFinite(Date.parse(published))
    ? new Date(published).toISOString()
    : extractDate(block);
  return {
    id: feed.id + "-" + safeLink.pathname.replace(/[^a-z0-9]+/gi, "-").slice(-48),
    title, url: safeLink.toString(), domain: feed.host, publisher: feed.publisher,
    description: description.slice(0, 2_500), content: "", publishedAt, sourceKind: "feed"
  };
}

export function parseSyndicationFeed(xml, feed) {
  const text = String(xml || "");
  const items = [];
  const atom = /<feed\b/i.test(text);
  const expression = atom ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  for (const match of text.matchAll(expression)) {
    const item = parseFeedItem(match[1], atom ? "atom" : "rss", feed);
    if (item) items.push(item);
    if (items.length >= MAX_FEED_ITEMS) break;
  }
  return items;
}

export function parseSitemapLocations(xml) {
  const text = String(xml || "");
  const locations = [];
  for (const match of text.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/gi)) {
    const value = decodeEntities(match[1]).trim();
    if (value) locations.push(value);
    if (locations.length >= 2_000) break;
  }
  return { isIndex: /<sitemapindex\b/i.test(text), locations };
}

export function extractPageContent(html, pageUrl) {
  const source = String(html || "");
  const title = stripMarkup((source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const metaDescription = (source.match(/<meta\b[^>]*(?:name|property)=["'](?:description|og:description|twitter:description)["'][^>]*content=["']([^"']*)["'][^>]*>/i) || [])[1] || "";
  const cleaned = source
    .replace(/<(script|style|noscript|svg|iframe|nav|footer|header|aside|form|button|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const paragraphs = [];
  for (const match of cleaned.matchAll(/<(?:p|h1|h2|h3|li)\b[^>]*>([\s\S]*?)<\/(?:p|h1|h2|h3|li)>/gi)) {
    const paragraph = stripMarkup(match[1]);
    if (paragraph.length >= 55 && paragraph.length <= 1_200 && !paragraphs.includes(paragraph)) paragraphs.push(paragraph);
    if (paragraphs.length >= 28) break;
  }
  let canonical = pageUrl;
  const canonicalHref = (source.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i) || [])[1];
  if (canonicalHref) {
    try {
      const url = new URL(decodeEntities(canonicalHref), pageUrl);
      if (url.protocol === "https:" && url.hostname === new URL(pageUrl).hostname) canonical = url.toString();
    } catch {}
  }
  const content = [stripMarkup(metaDescription), ...paragraphs].filter(Boolean).join("\n").slice(0, 16_000);
  return {
    title: title || new URL(pageUrl).pathname.split("/").filter(Boolean).pop() || new URL(pageUrl).hostname,
    url: canonical,
    description: stripMarkup(metaDescription).slice(0, 900),
    content,
    publishedAt: extractDate(source)
  };
}

function createSitemapCandidates(query, sitemap, locations) {
  return locations
    .map(value => safeSourceUrl(value, sitemap.host))
    .filter(Boolean)
    .map(url => ({
      url: url.toString(),
      title: url.pathname.split("/").filter(Boolean).pop()?.replace(/[-_]/g, " ") || sitemap.publisher,
      score: scoreText(query, url.pathname, url.hostname)
    }))
    .filter(item => item.score > 0 && item.score >= 2)
    .sort((left, right) => right.score - left.score)
    .slice(0, 4);
}

async function loadSitemapCandidates(query, sitemap, helpers) {
  const { fetchImpl, robotsFor } = helpers;
  const policy = await robotsFor(sitemap.host);
  if (!policy || !policy.searchAllowed || !isRobotsAllowed(new URL(sitemap.url).pathname, policy)) return [];
  const root = await downloadText(sitemap.url, {
    fetchImpl, expectedHost: sitemap.host, maxBytes: MAX_FEED_BYTES, cacheSeconds: 3_600,
    accept: "application/xml,text/xml;q=0.9,*/*;q=0.1"
  });
  if (root.status < 200 || root.status >= 300) return [];
  const parsed = parseSitemapLocations(root.text);
  let locations = parsed.locations;
  if (parsed.isIndex) {
    const nested = createSitemapCandidates(query, sitemap, locations).slice(0, 2);
    locations = [];
    for (const candidate of nested) {
      if (policy.crawlDelay > 0 || !isRobotsAllowed(new URL(candidate.url).pathname, policy)) continue;
      const child = await downloadText(candidate.url, {
        fetchImpl, expectedHost: sitemap.host, maxBytes: MAX_FEED_BYTES, cacheSeconds: 3_600,
        accept: "application/xml,text/xml;q=0.9,*/*;q=0.1"
      });
      if (child.status >= 200 && child.status < 300) locations.push(...parseSitemapLocations(child.text).locations);
    }
  }
  return createSitemapCandidates(query, sitemap, locations)
    .filter(candidate => {
      const url = new URL(candidate.url);
      return policy.crawlDelay <= 0 && isRobotsAllowed(url.pathname, policy);
    })
    .slice(0, 3)
    .map(candidate => ({
      id: sitemap.id + "-" + new URL(candidate.url).pathname.replace(/[^a-z0-9]+/gi, "-").slice(-48),
      title: candidate.title, url: candidate.url, domain: sitemap.host,
      publisher: sitemap.publisher, description: "", content: "",
      publishedAt: null, sourceKind: "sitemap", relevance: candidate.score
    }));
}

async function readRobots(host, fetchImpl) {
  try {
    const result = await downloadText("https://" + host + "/robots.txt", {
      fetchImpl, expectedHost: host, maxBytes: 180_000, cacheSeconds: 3_600,
      accept: "text/plain,*/*;q=0.1"
    });
    if (result.status === 404 || result.status === 410) return parseRobotsTxt("");
    if (result.status < 200 || result.status >= 300) return null;
    return parseRobotsTxt(result.text);
  } catch {
    return null;
  }
}

function infrastructureRelationship(sources) {
  if (!sources?.length) {
    return {
      level: "unknown",
      label: "Not enough evidence to determine relevance",
      explanation: "EVE did not retrieve enough matching public material to decide whether this question relates to Evechain. It will not label a topic unrelated without evidence.",
      components: []
    };
  }
  const corpus = normalize((sources || []).map(source =>
    [source.title, source.publisher, source.description, source.content].join(" ")
  ).join(" "));
  const directMatches = [];
  for (const component of DIRECT_STACK) {
    if (component.terms.some(term => corpus.includes(normalize(term)))) directMatches.push(component.label);
  }
  if (directMatches.length) {
    return {
      level: "direct",
      label: "Directly related to Evechain",
      explanation: "The retrieved material names technology or a component already used in Evechain's core, Node Console, cloud delivery, supported provider connections, or build pipeline.",
      components: directMatches
    };
  }
  const adjacentMatches = [];
  for (const component of ADJACENT_STACK) {
    if (component.terms.some(term => corpus.includes(normalize(term)))) adjacentMatches.push(component.label);
  }
  if (adjacentMatches.length) {
    return {
      level: "indirect",
      label: "Indirectly related to Evechain infrastructure",
      explanation: "The sources cover adjacent technologies that can affect node hosting, network reliability, security, data or scaling. They may inform Evechain's engineering decisions, but the retrieved material does not show them as current deployed components.",
      components: adjacentMatches
    };
  }
  return {
    level: "unrelated",
    label: "Not related to Evechain's main infrastructure",
    explanation: "The retrieved material has no meaningful overlap with Evechain Core, the Node Agent, supported cloud-provider connections, the Cloudflare-hosted Node Console, or network operations.",
    components: []
  };
}

function chooseKeyPoints(query, sources) {
  const candidates = [];
  for (const source of sources) {
    const content = [source.title, source.description, source.content].filter(Boolean).join("\n");
    const sentences = content.split(/(?<=[.!?])\s+(?=[A-Z0-9“"'(])/)
      .map(sentence => sentence.trim())
      .filter(sentence => sentence.length >= 55 && sentence.length <= 520);
    for (const sentence of sentences) {
      const score = scoreText(query, sentence);
      if (score > 0) candidates.push({ text: sentence, sourceId: source.id, score });
    }
  }
  candidates.sort((left, right) => right.score - left.score || left.text.length - right.text.length);
  const picked = [];
  const perSource = new Set();
  for (const candidate of candidates) {
    if (perSource.has(candidate.sourceId)) continue;
    const words = candidate.text.match(/\S+/g) || [];
    const text = words.length > 25 ? words.slice(0, 25).join(" ") + "…" : candidate.text;
    perSource.add(candidate.sourceId);
    picked.push({ text, sourceIds: [candidate.sourceId] });
    if (picked.length >= 5) break;
  }
  return picked;
}

export function buildResearchDraft(query, sources, coverage = {}) {
  const keyPoints = chooseKeyPoints(query, sources || []);
  const usableSources = (sources || []).filter(source => source.title && source.url);
  const answer = keyPoints.length
    ? "Based on the public sources retrieved, here are the most relevant points about “" + query.trim() + "”. " + keyPoints.map(point => point.text).join(" ")
    : "EVE could not find enough matching detail in the public feeds and sitemaps currently available to it. Try a more specific phrase or a direct topic such as a technology, provider, protocol, or security standard.";
  return {
    query: query.trim(),
    answer,
    keyPoints,
    relationship: infrastructureRelationship(usableSources),
    sources: usableSources.map(source => ({
      id: source.id, title: source.title, publisher: source.publisher,
      domain: source.domain, url: source.url, publishedAt: source.publishedAt || null,
      excerpt: ""
    })),
    coverage: {
      sourceCount: usableSources.length,
      feedsChecked: coverage.feedsChecked || 0,
      sitemapsChecked: coverage.sitemapsChecked || 0,
      pagesRead: coverage.pagesRead || 0,
      fetchedAt: coverage.fetchedAt || new Date().toISOString(),
      scope: "EVE searches public RSS/Atom feeds and pages in published sitemaps that permit search crawling. It does not crawl the entire internet or scrape blocked search-engine result pages."
    }
  };
}

export async function researchPublicWeb(query, options = {}) {
  const question = String(query || "").trim();
  if (question.length < 3 || question.length > MAX_QUERY_LENGTH) {
    throw Object.assign(new Error("Enter a research question between 3 and 220 characters."), { status: 400 });
  }
  const fetchImpl = options.fetchImpl || fetch;
  const fetchedAt = (options.now instanceof Date ? options.now : new Date()).toISOString();
  const robotsCache = new Map();
  const robotsFor = host => {
    if (!robotsCache.has(host)) robotsCache.set(host, readRobots(host, fetchImpl));
    return robotsCache.get(host);
  };

  const feedResults = await Promise.all(PUBLIC_FEEDS.map(async feed => {
    try {
      const policy = await robotsFor(feed.host);
      if (!policy || !policy.searchAllowed || !isRobotsAllowed(new URL(feed.url).pathname, policy)) return [];
      const response = await downloadText(feed.url, {
        fetchImpl, expectedHost: feed.host, maxBytes: MAX_FEED_BYTES, cacheSeconds: 600,
        accept: "application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.1"
      });
      if (response.status < 200 || response.status >= 300) return [];
      return parseSyndicationFeed(response.text, feed)
        .map(item => ({ ...item, relevance: scoreText(question, item.title, item.description) }))
        .filter(item => item.relevance > 0)
        .sort((left, right) => right.relevance - left.relevance)
        .slice(0, 2);
    } catch {
      return [];
    }
  }));

  const sitemapResults = await Promise.all(PUBLIC_SITEMAPS.map(async sitemap => {
    try {
      return await loadSitemapCandidates(question, sitemap, { fetchImpl, robotsFor });
    } catch {
      return [];
    }
  }));

  const candidates = [...feedResults.flat(), ...sitemapResults.flat()]
    .sort((left, right) => right.relevance - left.relevance)
    .filter((item, index, all) => all.findIndex(other => other.url === item.url) === index)
    .slice(0, 12);

  const sources = [];
  const pageHosts = new Set();
  const successfullyReadHosts = new Set();
  const fallbackCandidates = candidates.map(candidate => ({ ...candidate, retrievedAt: fetchedAt }));
  for (const candidate of fallbackCandidates) {
    if (sources.length >= MAX_RESULTS) break;
    const host = candidate.domain;
    if (pageHosts.has(host)) {
      sources.push(candidate);
      continue;
    }
    const policy = await robotsFor(host);
    const url = safeSourceUrl(candidate.url, host);
    if (!url || !policy || !policy.searchAllowed || policy.crawlDelay > 0 || !isRobotsAllowed(url.pathname, policy)) {
      sources.push(candidate);
      continue;
    }
    try {
      const response = await downloadText(url.toString(), {
        fetchImpl, expectedHost: host, maxBytes: MAX_PAGE_BYTES, cacheSeconds: 1_800,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1"
      });
      if (response.status >= 200 && response.status < 300) {
        const page = extractPageContent(response.text, url.toString());
        if (page.content || page.description) {
          sources.push({
            ...candidate, ...page, id: candidate.id,
            publisher: candidate.publisher, domain: host,
            sourceKind: candidate.sourceKind, retrievedAt: fetchedAt
          });
          pageHosts.add(host);
          successfullyReadHosts.add(host);
          continue;
        }
      }
    } catch {}
    sources.push(candidate);
    pageHosts.add(host);
  }

  const ranked = sources
    .map(source => ({ ...source, relevance: scoreText(question, source.title, source.description, source.content) }))
    .sort((left, right) => right.relevance - left.relevance)
    .slice(0, MAX_RESULTS);
  return buildResearchDraft(question, ranked, {
    feedsChecked: PUBLIC_FEEDS.length,
    sitemapsChecked: PUBLIC_SITEMAPS.length,
    pagesRead: successfullyReadHosts.size,
    fetchedAt
  });
}

export const WEB_RESEARCH_LIMITS = Object.freeze({
  maxQueryLength: MAX_QUERY_LENGTH,
  maxResults: MAX_RESULTS,
  feedCount: PUBLIC_FEEDS.length,
  sitemapCount: PUBLIC_SITEMAPS.length
});
