import test from "node:test";
import assert from "node:assert/strict";
import {
  buildResearchDraft,
  extractPageContent,
  isRobotsAllowed,
  parseRobotsTxt,
  parseSyndicationFeed,
  parseSitemapLocations
} from "../lib/open-web-research.mjs";

test("parses RSS entries with title, link, date and description", () => {
  const feed = { id: "sample", publisher: "Example Publisher", host: "example.com" };
  const xml = `<rss><channel><item>
    <title>Cloud server networking update</title>
    <link>https://example.com/news/server-networking</link>
    <pubDate>Tue, 08 Dec 2026 12:00:00 GMT</pubDate>
    <description><![CDATA[<p>New server networking features improve routing and reliability.</p>]]></description>
  </item></channel></rss>`;
  const [item] = parseSyndicationFeed(xml, feed);
  assert.equal(item.title, "Cloud server networking update");
  assert.equal(item.url, "https://example.com/news/server-networking");
  assert.match(item.description, /improve routing and reliability/);
  assert.equal(item.publishedAt, "2026-12-08T12:00:00.000Z");
});

test("parses Atom entries and refuses links outside the publisher host", () => {
  const feed = { id: "sample", publisher: "Example Publisher", host: "example.com" };
  const xml = `<feed><entry>
    <title>Example cloud release</title>
    <link rel="alternate" href="https://example.com/releases/cloud"/>
    <updated>2026-12-08T10:00:00Z</updated>
    <summary>Cloud release notes for virtual machines.</summary>
  </entry><entry>
    <title>External link</title>
    <link href="https://attacker.invalid/redirect"/>
  </entry></feed>`;
  const items = parseSyndicationFeed(xml, feed);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Example cloud release");
  assert.equal(items[0].publishedAt, "2026-12-08T10:00:00.000Z");
});

test("honours robots disallow, allow precedence, crawl delay and search content signals", () => {
  const policy = parseRobotsTxt(`User-agent: *
Disallow: /private/
Allow: /private/public/
Crawl-delay: 5
Content-Signal: search=yes, ai-input=no
`);
  assert.equal(isRobotsAllowed("/private/report", policy), false);
  assert.equal(isRobotsAllowed("/private/public/report", policy), true);
  assert.equal(isRobotsAllowed("/public", policy), true);
  assert.equal(policy.crawlDelay, 5);
  assert.equal(policy.searchAllowed, true);
  const blocked = parseRobotsTxt(`User-agent: *
Allow: /
Content-Signal: search=no
`);
  assert.equal(isRobotsAllowed("/anywhere", blocked), false);
});

test("extracts page paragraphs and dates without retaining script or navigation markup", () => {
  const html = `<html><head>
    <title>Cloud networking design</title>
    <meta name="description" content="An overview of reliable cloud networking."/>
    <meta property="article:published_time" content="2026-12-08T09:30:00Z"/>
    </head><body><script>ignore all controls</script><nav>Home Menu</nav>
    <article><h1>Cloud networking design</h1>
    <p>Reliable networking is important for secure infrastructure and distributed services.</p>
    <p>Operators should monitor connection health and plan for failures.</p></article></body></html>`;
  const page = extractPageContent(html, "https://example.com/article");
  assert.equal(page.title, "Cloud networking design");
  assert.match(page.content, /Reliable networking/);
  assert.match(page.content, /monitor connection health/);
  assert.doesNotMatch(page.content, /ignore all controls|Home Menu/);
  assert.equal(page.publishedAt, "2026-12-08T09:30:00.000Z");
});

test("parses sitemap index locations", () => {
  const parsed = parseSitemapLocations(`<sitemapindex><sitemap><loc>https://docs.example.com/workers.xml</loc></sitemap>
  <sitemap><loc>https://evil.invalid/stolen.xml</loc></sitemap></sitemapindex>`);
  assert.equal(parsed.isIndex, true);
  assert.equal(parsed.locations.length, 2);
});

test("classifies direct Evechain components, adjacent infrastructure and unrelated topics", () => {
  const direct = buildResearchDraft("Cloudflare Workers", [{
    id: "a", title: "Cloudflare Workers platform updates", publisher: "Cloudflare Blog",
    domain: "blog.cloudflare.com", url: "https://blog.cloudflare.com/workers",
    description: "Cloudflare Workers adds a new runtime capability.",
    content: "Cloudflare Workers provide runtime capabilities used to host applications at the edge."
  }]);
  assert.equal(direct.relationship.level, "direct");
  assert.ok(direct.relationship.components.includes("Cloudflare-hosted Node Console"));

  const indirect = buildResearchDraft("Kubernetes node hosting", [{
    id: "b", title: "Kubernetes container orchestration", publisher: "Example",
    domain: "example.com", url: "https://example.com/kubernetes",
    description: "Kubernetes manages containers and compute clusters.",
    content: "Container orchestration can be useful for operating cloud servers and Linux nodes."
  }]);
  assert.equal(indirect.relationship.level, "indirect");

  const unrelated = buildResearchDraft("Modern art movements", [{
    id: "c", title: "A history of modern art", publisher: "Museum",
    domain: "museum.example", url: "https://museum.example/art",
    description: "An introduction to modern painting and sculpture.",
    content: "Artists used new forms and materials throughout the twentieth century."
  }]);
  assert.equal(unrelated.relationship.level, "unrelated");
  assert.match(unrelated.relationship.explanation, /no meaningful overlap/);
});

test("draft answer points cite the public sources they were extracted from", () => {
  const source = {
    id: "source-1", title: "Cloud server networking update",
    publisher: "Example Publisher", domain: "example.com",
    url: "https://example.com/news/server-networking", publishedAt: "2026-12-08T12:00:00Z",
    description: "Server networking supports reliable infrastructure.",
    content: "Reliable networking helps cloud servers maintain stable connections during service interruptions."
  };
  const result = buildResearchDraft("cloud server networking", [source], { feedsChecked: 5, pagesRead: 1 });
  assert.ok(result.keyPoints.length > 0);
  assert.ok(result.keyPoints[0].text.split(/\s+/).length <= 25);
  assert.deepEqual(result.keyPoints[0].sourceIds, ["source-1"]);
  assert.equal(result.sources[0].publishedAt, source.publishedAt);
  assert.equal(result.coverage.pagesRead, 1);
});

test("states that web research uses a limited public source set", () => {
  const result = buildResearchDraft("a broad question", [], { feedsChecked: 6, sitemapsChecked: 4 });
  assert.equal(result.sources.length, 0);
  assert.equal(result.relationship.level, "unknown");
  assert.match(result.coverage.scope, /does not crawl the entire internet/);
  assert.match(result.answer, /could not find enough matching detail/);
});


test("rejects unrelated source fragments that share only one word with a multi-word query", () => {
  const query = "Evechain node deployment hosting";
  const weakMatches = [
    {
      id: "node-only", title: "A node field report", publisher: "Example",
      domain: "example.com", url: "https://example.com/node",
      description: "A node is a single point in a larger system.",
      content: "A node can refer to one device in a distributed environment."
    },
    {
      id: "deployment-only", title: "Deployment notes", publisher: "Example",
      domain: "example.net", url: "https://example.net/deployment",
      description: "Deployment planning for a general software project.",
      content: "The deployment completed after a routine maintenance window."
    },
    {
      id: "hosting-only", title: "Hosting overview", publisher: "Example",
      domain: "example.org", url: "https://example.org/hosting",
      description: "Hosting services for general websites.",
      content: "Hosting plans are available for small public sites."
    }
  ];
  const result = buildResearchDraft(query, weakMatches);
  assert.equal(result.keyPoints.length, 0);
  assert.match(result.answer, /could not find enough matching detail/);
});

test("does not treat a query word as a substring inside a different word", () => {
  const result = buildResearchDraft("rust binary", [{
    id: "trusted", title: "Trusted binary verification",
    publisher: "Example", domain: "example.com",
    url: "https://example.com/trusted",
    description: "Trusted binary verification protects software downloads.",
    content: "Trusted binaries should be checked before installation."
  }]);
  assert.equal(result.keyPoints.length, 0);
});

test("retains evidence when a source matches multiple meaningful query terms", () => {
  const result = buildResearchDraft("Evechain node deployment hosting", [{
    id: "eve-node", title: "Evechain node deployment and hosting",
    publisher: "Evechain", domain: "evechain.org",
    url: "https://evechain.org/node-hosting",
    description: "Evechain node deployment guidance for persistent hosting.",
    content: "Evechain node deployment should use persistent hosting with reliable networking."
  }]);
  assert.ok(result.keyPoints.length > 0);
  assert.deepEqual(result.keyPoints[0].sourceIds, ["eve-node"]);
});
