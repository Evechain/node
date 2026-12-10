import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("the authenticated workspace exposes dashboard, deployment, provider, guide, status and search routes", async () => {
  const routes = [
    "app/page.tsx", "app/dashboard/page.tsx", "app/deployments/page.tsx", "app/deploy/page.tsx", "app/providers/page.tsx",
    "app/guide/page.tsx", "app/status/page.tsx", "app/console/page.tsx", "app/search/page.tsx", "app/settings/page.tsx"
  ];
  for (const route of routes) await fs.access(path.join(root, route));
  const tree = await fs.readdir(path.join(root, "app"));
  assert.ok(tree.includes("layout.tsx"));
  assert.ok(tree.includes("globals.css"));
});

test("the application sidebar points only to existing workspace routes", async () => {
  const routeFolders = ["app/dashboard", "app/deployments", "app/deploy", "app/providers", "app/guide", "app/status", "app/console", "app/search", "app/settings"];
  for (const folder of routeFolders) await fs.access(path.join(root, folder, "page.tsx"));
  const header = await fs.readFile(path.join(root, "app/components/site-header.tsx"), "utf8");
  for (const href of ['href: "/dashboard"', 'href: "/deployments"', 'href: "/providers"', 'href: "/guide"', 'href: "/status"', 'href: "/console"', 'href: "/search"'])
    assert.ok(header.includes(href), "sidebar must include " + href);
  assert.match(header, /app-sidebar/);
  assert.doesNotMatch(header, /Settings size=/);
});

test("EVE Intelligence uses a bottom composer and ranks local workspace and provider matches", async () => {
  const search = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  const css = await fs.readFile(path.join(root, "app/globals.css"), "utf8");
  const header = await fs.readFile(path.join(root, "app/components/site-header.tsx"), "utf8");
  assert.match(search, /const INDEX:/);
  assert.match(search, /FREE_COMPUTE_CATALOG/);
  assert.match(search, /const DIRECTORY_INDEX/);
  assert.match(search, /EXPANSIONS/);
  assert.match(search, /editDistance/);
  assert.match(search, /function scoreItem/);
  assert.match(search, /buildIntelligenceSummary/);
  assert.match(search, /eve-intelligence-summary/);
  assert.match(search, /runWebResearch/);
  assert.match(search, /shouldResearchPublicWeb/);
  assert.match(search, /event\.key === "Enter"[\s\S]{0,240}handleSubmit\(\)/);
  assert.ok(search.includes('const [submittedQuery, setSubmittedQuery] = useState("");'));
  assert.match(search, /const draftAnalysis = useMemo/);
  assert.match(search, /onChange=\{event => \{\s*if \(!sessionLocked\) setQuery\(event\.target\.value\);\s*\}\}/s);
  assert.match(search, /event\.key === "Enter"[\s\S]{0,240}handleSubmit\(\)/);
  assert.match(search, /className="eve-intelligence-search-icon"/);
  assert.match(search, /setSubmittedQuery\(question\)/);
  assert.match(search, /onClick=\{handleSubmit\}/);
  assert.match(search, /className="eve-intelligence-submit"/);
  assert.doesNotMatch(search, /I'm thinking through your question/);
  assert.match(search, /LIVE MATCHES/);
  assert.match(search, /displayMatches/);
  assert.match(search, /const hasSubmittedQuery = submittedQuery\.trim\(\)\.length > 0/);
  assert.match(search, /!displayQuery\.trim\(\)/);
  assert.ok(search.includes("/api/intelligence/research"));
  assert.doesNotMatch(search, /Research web|eve-intelligence-web-button|<Globe/);
  assert.match(search, /TOP RESULT/);
  assert.match(search, /className="eve-intelligence-top-result"/);
  assert.match(search, /className="eve-intelligence-answer"/);
  assert.match(search, /<Bot size=/);
  assert.match(search, /<strong>Eve Intelligence<\/strong>/);
  assert.match(search, /getKnowledgeAnswer/);
  assert.match(search, /isDefinitionQuestion/);
  assert.match(search, /!isDrafting && !definitionQuestion && displayMatches.length/);
  assert.match(search, /definitionQuestion && knowledgeAnswer/);
  assert.match(search, /eve-intelligence-documentation/);
  assert.match(search, /DOCUMENTATION/);
  assert.match(search, /Project documentation and verified workspace guidance/);
  assert.match(search, /aria-label={definitionQuestion \? "Documentation" : "Search results"}/);
  assert.match(search, /{eveSummary.title}/);
  assert.ok(!search.includes("{intelligenceSummary.title}"));
  assert.ok(search.indexOf('className="eve-intelligence-top-result"') < search.indexOf('className="eve-intelligence-answer"'), "the top result must appear before Eve's answer");
  assert.match(search, /I'm checking relevant public sources, comparing the information and preparing a verified analysis for/);
  assert.match(search, /RELATION TO EVECHAIN INFRASTRUCTURE/);
  assert.match(search, /eve-intelligence-web-sources/);
  assert.doesNotMatch(search, /WEB RESEARCH · MODEL-FREE|EVE draft answer|0 sources|There was not enough matching source text to draft an answer|Research findings/);
  assert.match(search, /if \(!submittedQuery\.trim\(\)\) return \[\]/);
  assert.match(search, /activeCategory/);
  assert.match(search, /aria-live="polite"/);
  assert.match(search, /eve-intelligence-scroll/);
  assert.match(search, /eve-intelligence-composer/);
  assert.ok(
    search.indexOf('className="eve-intelligence-composer"') > search.indexOf('className="eve-intelligence-scroll"'),
    "the search composer must follow the scrollable results in the layout"
  );
  assert.match(css, /\.eve-intelligence-composer\s*\{[^}]*position:\s*fixed;[^}]*bottom:\s*0;/s);
  assert.match(css, /\.eve-intelligence-submit/);
  assert.match(css, /\.eve-intelligence-thinking/);
  assert.match(css, /\.eve-intelligence-scroll\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(search, /EVE Intelligence/);
  assert.doesNotMatch(search, /Provider directory|Workspace tools|Helpful matching|START WITH A TASK|Search in natural language/);
  assert.doesNotMatch(search, /ASK EVE INTELLIGENCE|Context-aware local search|Command size=|CornerDownLeft/);
  assert.match(search, /placeholder=\{sessionLocked \? "Session complete — close to start another" : "Ask Evechain…"\}/);
  assert.match(search, /eve-intelligence-search-icon/);
  assert.match(search, /eve-intelligence-clear/);
  assert.match(css, /Standalone glass search composer/);
  assert.match(css, /background: transparent !important;/);
  assert.match(css, /backdrop-filter: blur\(30px\) saturate\(180%\)/);
  assert.match(css, /border-radius: 25px/);
  assert.match(css, /EVE Intelligence result summaries/);
  assert.match(css, /\.eve-intelligence-summary-body/);
  assert.match(css, /Unified Eve answer and ranked first result/);
  assert.match(css, /\.eve-intelligence-top-result/);
  assert.match(css, /\.eve-intelligence-answer/);
  assert.match(css, /\.eve-intelligence-answer-icon/);
  assert.doesNotMatch(css, /\.eve-intelligence-web-button/);
  assert.match(search, /<Bot size=/);
  assert.doesNotMatch(search, /eve-intelligence-ai\.svg/);
  assert.doesNotMatch(search, /Evechain discovery|Ever Intelligent|Tell Ever/);
  assert.doesNotMatch(search, /Search naturally\. Find the right provider/);
  assert.doesNotMatch(search, /CATEGORIES|Explore the whole workspace/);
  assert.match(header, /EVE Intelligence/);
  assert.doesNotMatch(header, /Ever Intelligent/);
});

test("the retired static HTML website and public console files are absent", async () => {
  await assert.rejects(fs.access(path.join(root, "web")));
  for (const file of ["public/console.html", "public/app.js", "public/styles.css"])
    await assert.rejects(fs.access(path.join(root, file)));
  const publicAssets = await fs.readdir(path.join(root, "public"));
  assert.ok(publicAssets.includes("evechain-mark.svg"));
});

test("operator console uses the account control plane and keeps Agent credentials ephemeral", async () => {
  const page = await fs.readFile(path.join(root, "app/console/page.tsx"), "utf8");
  const component = await fs.readFile(path.join(root, "app/console/operator-console.tsx"), "utf8");
  assert.match(page, /OperatorConsole/);
  assert.match(component, /\/api\/deployments\?limit=50/);
  assert.match(component, /\/api\/deployment\/capabilities/);
  assert.match(component, /\/api\/bootstrap/);
  assert.match(component, /\/api\/node\/action/);
  assert.match(component, /\/api\/node\/manifest/);
  assert.match(component, /\/api\/session/);
  assert.match(component, /credentials:.*omit/);
  assert.match(component, /Agent bearer credentials stay in page memory/);
  assert.match(component, /Delete cloud server/);
  assert.match(component, /providerFilter/);
  assert.match(component, /type ConsoleTab = "overview" \\| "deployments" \\| "nodes" \\| "activity"/);
  assert.match(component, /aria-label="Operator console sections"/);
  assert.match(component, /Overview/);
  assert.match(component, /Node operations/);
  assert.match(component, /activeTab === "deployments"/);
  assert.match(component, /setActiveTab\\("nodes"\\)/);
  assert.match(component, /setActiveTab\\("deployments"\\)/);
  assert.match(component, /runtimeFilter/);
  assert.match(component, /sortMode/);
  assert.match(component, /Pause updates/);
  assert.match(component, /Export filtered CSV/);
  assert.match(component, /Fleet events/);
  assert.match(component, /downloadLogs/);
  assert.match(component, /copyIdentity/);
  assert.match(component, /exportDeployments/);
  assert.match(component, /Recent operations/);
  assert.match(component, /setProviderFilter\("all"\)/);
  assert.match(component, /EveIntelligenceInsight/);
  assert.match(component, /page="\/console"/);
  assert.doesNotMatch(component, /localStorage|operator-controller|operator-console-markup|console\.css/);
});

test("every workspace page remains protected by the Evechain account session", async () => {
  const layout = await fs.readFile(path.join(root, "app/layout.tsx"), "utf8");
  const access = await fs.readFile(path.join(root, "app/components/account-access.tsx"), "utf8");
  const header = await fs.readFile(path.join(root, "app/components/site-header.tsx"), "utf8");
  assert.match(layout, /getAccountFromToken/);
  assert.match(layout, /AccountAccess/);
  assert.match(access, /api\/account\/login/);
  assert.match(access, /api\/account\/register/);
  assert.match(access, /useState<Method>\("email"\)/);
  assert.match(access, /Use Telegram instead \(optional\)/);
  assert.match(access, /You can create an account without Telegram/);
  assert.match(access, /api\/account\/verify\/phone/);
  assert.match(access, /api\/account\/verify\/complete/);
  assert.match(header, /api\/account\/session/);
});
