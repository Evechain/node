import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const required = [
  "app/layout.tsx", "app/globals.css", "app/page.tsx", "app/dashboard/page.tsx", "app/deployments/page.tsx",
  "app/deploy/page.tsx", "app/providers/page.tsx", "app/guide/page.tsx", "app/status/page.tsx", "app/search/page.tsx", "app/search/workspace/page.tsx", "app/settings/page.tsx",
  "app/console/page.tsx", "app/console/operator-console.tsx",
  "app/loading.tsx", "app/components/evechain-loader.tsx", "app/components/daytona-sandbox-manager.tsx", "app/components/github-codespaces-manager.tsx", "app/components/free-vps-directory.tsx",
  "app/components/site-header.tsx", "app/components/site-footer.tsx", "app/components/account-access.tsx",
  "app/components/provider-logo.tsx", "app/components/deploy-wizard.tsx", "app/components/deploy-workspace.tsx", "app/components/provider-connections-panel.tsx", "app/components/service-status.tsx",
  "app/components/dashboard-panel.tsx", "app/components/deployment-center.tsx", "app/components/search-panel.tsx", "app/components/eve-intelligence-chat.tsx",
  "app/components/ui/button.tsx", "app/components/ui/badge.tsx", "app/components/eve-intelligence-insight.tsx",
  "app/api/account/register/route.js", "app/api/account/login/route.js", "app/api/account/session/route.js",
  "app/api/account/verify/email/route.js", "app/api/account/verify/phone/route.js", "app/api/account/verify/complete/route.js",
  "app/api/account/telegram/webhook/route.js", "app/api/account/oauth/[provider]/route.js", "app/api/account/oauth/[provider]/callback/route.js",
  "app/api/deployment/capabilities/route.js", "app/api/deployments/route.js", "app/api/deployments/[id]/route.js", "app/api/providers/route.js",
  "app/api/providers/[provider]/inspect/route.js", "app/api/providers/[provider]/connection/route.js", "app/api/providers/kaggle/session/route.js", "app/api/providers/daytona/sandboxes/route.js", "app/api/providers/github-codespaces/oauth/start/route.js", "app/api/providers/github-codespaces/codespaces/route.js", "app/api/live/route.js", "app/api/intelligence/chat/route.js", "app/api/intelligence/assist/route.js",
  "lib/account-auth.mjs", "lib/eve-ai.mjs", "lib/eve-persona.mjs", "lib/provider-connections.mjs", "lib/account-integrations.mjs", "lib/github-codespaces.mjs", "lib/vps-recommendations.mjs", "lib/free-compute-catalog.mjs",
  "lib/cloud-provider-helpers.mjs", "lib/cloud-providers-extra.mjs", "lib/eve-guidance-cache.mjs", "migrations/0002_accounts.sql", "migrations/0009_eve_ai.sql", "migrations/0010_eve_guidance_cache.sql",
  "migrations/0003_account_identity_verification.sql", "migrations/0004_persistent_provider_connections.sql", "migrations/0005_account_owned_deployments.sql", "public/evechain-mark.svg", "tsconfig.json"
];

test("Next.js app, account gate, operational dashboard and workspace routes are present", async () => {
  for (const file of required) await fs.access(path.join(root, file));
  await assert.rejects(fs.access(path.join(root, "web")));
  await assert.rejects(fs.access(path.join(root, "public/console.html")));
  await assert.rejects(fs.access(path.join(root, "public/app.js")));
  await assert.rejects(fs.access(path.join(root, "public/styles.css")));
});

test("React frontend uses Tailwind, local variable fonts and real provider brand logos", async () => {
  const config = await fs.readFile(path.join(root, "postcss.config.mjs"), "utf8");
  const css = await fs.readFile(path.join(root, "app/globals.css"), "utf8");
  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  const logos = await fs.readFile(path.join(root, "app/components/provider-logo.tsx"), "utf8");
  assert.match(config, /@tailwindcss\/postcss/);
  assert.match(css, /@import "tailwindcss"/);
  assert.match(css, /@fontsource-variable\/inter/);
  assert.match(css, /@fontsource-variable\/dm-sans/);
  assert.match(css, /input:hover,textarea:hover,select:hover/);
  assert.match(css, /app-sidebar/);
  assert.equal(pkg.devDependencies.tailwindcss, "4.3.5");
  assert.ok(pkg.dependencies["@icons-pack/react-simple-icons"]);
  assert.ok(pkg.dependencies["@fontsource-variable/inter"]);
  assert.ok(pkg.devDependencies.typescript);
  assert.match(logos, /SiDigitalocean/);
  assert.match(logos, /SiHetzner/);
  assert.match(logos, /SiVultr/);
});

test("Settings are organized into accessible profile, security, display and privacy tabs", async () => {
  const settings = await fs.readFile(path.join(root, "app/components/settings-panel.tsx"), "utf8");
  for (const label of ["Profile", "Sign-in & Security", "Display & Layout", "Accessibility", "Workspace", "Data & Privacy"]) {
    assert.ok(settings.includes(label), "settings must include " + label);
  }
  assert.match(settings, /role="tablist"/);
  assert.match(settings, /role="tab"/);
  assert.match(settings, /role="tabpanel"/);
  assert.match(settings, /ArrowRight/);
  assert.match(settings, /ArrowLeft/);
  assert.match(settings, /aria-selected/);
  assert.match(settings, /resetPreferences/);
  assert.match(settings, /signOutThisDevice/);
  assert.match(settings, /exportAccountSummary/);
  assert.match(settings, /textSize/);
  assert.doesNotMatch(settings, /rounded-2xl border-slate-200 bg-white p-5/);
});

test("the twenty-two-provider compute showcase is progressive and appears in one place", async () => {
  const loader = await fs.readFile(path.join(root, "app/components/evechain-loader.tsx"), "utf8");
  const css = await fs.readFile(path.join(root, "app/globals.css"), "utf8");
  const directory = await fs.readFile(path.join(root, "app/components/free-vps-directory.tsx"), "utf8");
  const providersPage = await fs.readFile(path.join(root, "app/providers/page.tsx"), "utf8");
  const deploy = await fs.readFile(path.join(root, "app/deploy/page.tsx"), "utf8");
  const wizard = await fs.readFile(path.join(root, "app/components/deploy-wizard.tsx"), "utf8");
  const deployWorkspace = await fs.readFile(path.join(root, "app/components/deploy-workspace.tsx"), "utf8");
  const dashboard = await fs.readFile(path.join(root, "app/components/dashboard-panel.tsx"), "utf8");
  const adapters = await fs.readFile(path.join(root, "lib/cloud-providers-extra.mjs"), "utf8");
  assert.match(loader, /LoaderCircle/);
  assert.doesNotMatch(loader, /evechain-mark\.svg|evechain-loading-orbit/);
  assert.doesNotMatch(css, /evechain-loading-overlay|evechain-loader-spin/);
  assert.ok(directory.includes('item.group === "providers" && item.integrated === true'));
  assert.ok(directory.includes("provider-catalog-footer"));
  assert.ok(directory.includes("Connect <ArrowRight"));
  assert.ok(directory.includes("View more providers"));
  assert.ok(directory.includes("item.tags.slice(0, 3).map"));
  assert.ok(directory.includes('"Free"'));
  assert.ok(providersPage.includes("FreeVpsDirectory"));
  assert.ok(!deploy.includes("FreeVpsDirectory"));
  assert.ok(deploy.includes("DeployWorkspace"));
  assert.ok(deployWorkspace.includes("/api/deployments?limit=50"));
  assert.ok(deployWorkspace.includes("/api/deployment/capabilities"));
  assert.ok(deployWorkspace.includes("setInterval"));
  assert.ok(deployWorkspace.includes("Deploy node on "));
  assert.ok(deployWorkspace.includes("noServerCreated"));
  assert.ok(deployWorkspace.includes("chargesIncurred"));
  assert.ok(dashboard.includes("Connected providers"));
  assert.ok(dashboard.includes("Manage providers"));
  assert.ok(!dashboard.includes("providers.map"));
  assert.ok(wizard.includes("new URLSearchParams(window.location.search)"));
  assert.ok(wizard.includes('credentialFormat === "json"'));
  assert.ok(wizard.includes("JSON credentials"));
  assert.ok(wizard.includes("credentials: credentials.trim()"));
  assert.ok(!wizard.includes("filteredProviders"));
  for (const id of ["gcore", "cherry", "leaseweb", "hostinger", "kamatera", "contabo", "exoscale", "atlantic", "ovhcloud", "ionos", "aws", "google-cloud", "oracle", "azure", "kaggle", "daytona"])
    assert.ok(adapters.includes(id + ":") || adapters.includes('"' + id + '":'), "Missing additional provider adapter " + id);
  const intelligence = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  assert.ok(intelligence.includes('entry.group === "providers" && entry.integrated === true'));
  assert.ok(intelligence.includes('href: "/providers"'));
  assert.ok(intelligence.includes("encodeURIComponent(entry.providerId)"));
});

test("Cloudflare Worker uses OpenNext and keeps preview database isolated", async () => {
  const config = await fs.readFile(path.join(root, "wrangler.jsonc"), "utf8");
  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  const customWorker = await fs.readFile(path.join(root, "custom-worker.mjs"), "utf8");
  assert.ok(config.includes('"main": "custom-worker.mjs"'));
  assert.match(customWorker, /from "\.\/\.open-next\/worker\.js"/);
  assert.match(customWorker, /async scheduled/);
  assert.match(config, /"binding":\s*"DB"/);
  assert.match(config, /"evechain-node-deployments-preview"/);
  assert.equal(pkg.dependencies.next, "16.5.1");
  assert.equal(pkg.devDependencies["@opennextjs/cloudflare"], "1.20.20");
  assert.equal(pkg.scripts.build, "next build");
  assert.match(pkg.scripts["build:worker"], /opennextjs-cloudflare build/);
});

test("Evechain account authentication hashes passwords and stores only session token hashes", async () => {
  const auth = await fs.readFile(path.join(root, "lib/account-auth.mjs"), "utf8");
  const schema = await fs.readFile(path.join(root, "migrations/0002_accounts.sql"), "utf8");
  assert.match(auth, /PBKDF2/);
  assert.match(auth, /const PASSWORD_ITERATIONS = 100_000;/);
  assert.match(auth, /HttpOnly; SameSite=Lax/);
  assert.match(auth, /token_hash/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS evechain_accounts/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS evechain_account_sessions/);
});

test("all protected portal APIs re-check the server account session", async () => {
  const paths = [
    "app/api/deployment/capabilities/route.js", "app/api/deployments/route.js",
    "app/api/providers/route.js", "app/api/providers/[provider]/inspect/route.js", "app/api/providers/[provider]/connection/route.js", "app/api/providers/kaggle/session/route.js", "app/api/live/route.js"
  ];
  for (const file of paths) {
    const route = await fs.readFile(path.join(root, file), "utf8");
    assert.match(route, /getAccountFromRequest/);
  }
});

test("provider credentials are verified then stored only as account-scoped encrypted ciphertext", async () => {
  const route = await fs.readFile(path.join(root, "app/api/providers/[provider]/inspect/route.js"), "utf8");
  const vault = await fs.readFile(path.join(root, "lib/provider-connections.mjs"), "utf8");
  const schema = await fs.readFile(path.join(root, "migrations/0004_persistent_provider_connections.sql"), "utf8");
  assert.match(route, /readLimitedJson\(request,24576\)/);
  assert.match(route, /credentials\.length>16384/);
  assert.match(route, /inspectProvider\(provider,credentials,\{apiVersion\}\)/);
  assert.match(route, /saveProviderConnection\([\s\S]*env\.DB,env,account\.id,provider,credentials[\s\S]*result\.apiVersion/);
  assert.match(vault, /AES-GCM/);
  assert.match(vault, /additionalData:\s*associatedData\(accountId, provider\)/);
  assert.match(vault, /credential_ciphertext/);
  assert.match(schema, /PRIMARY KEY \(account_id, provider\)/);
});

test("provider connections are visible in the workspace, restorable and manually disconnectable", async () => {
  const listing = await fs.readFile(path.join(root, "app/api/providers/route.js"), "utf8");
  const connection = await fs.readFile(path.join(root, "app/api/providers/[provider]/connection/route.js"), "utf8");
  const panel = await fs.readFile(path.join(root, "app/components/provider-connections-panel.tsx"), "utf8");
  const header = await fs.readFile(path.join(root, "app/components/site-header.tsx"), "utf8");
  const wizard = await fs.readFile(path.join(root, "app/components/deploy-wizard.tsx"), "utf8");
  assert.match(listing, /listProviderConnections/);
  assert.match(listing, /connected:Boolean\(connection\)/);
  assert.match(connection, /getProviderConnectionCredential/);
  assert.match(connection, /deleteProviderConnection/);
  assert.match(panel, /Disconnect/);
  assert.match(wizard, /Update credentials/);
  assert.match(wizard, /Run a node on \{selected\.name\}/);
  assert.match(wizard, /\{selected\.connected \? <div/);
  assert.doesNotMatch(wizard, /selected\.connected && selected\.id !== "kaggle"/);
  assert.match(wizard, /Kaggle provides temporary notebook sessions/);
  assert.match(header, /connectedProviders/);
  assert.match(header, /Provider connections/);
  assert.match(header, /New deployment/);
  assert.match(header, /aria-current/);
  assert.match(header, /aria-label="Breadcrumb"/);
  assert.match(header, /role={menuOpen \? "dialog" : undefined}/);
  assert.ok(header.includes("keepFocusInside"));
  assert.ok(header.includes("getClientRects"));
  assert.ok(header.includes("previousFocus?.isConnected"));
  assert.match(header, /ref={sidebarRef}/);
  assert.match(header, /ref={closeButtonRef}/);
  assert.match(header, /ref={menuButtonRef}/);
  const navigationCss = await fs.readFile(path.join(root, "app/globals.css"), "utf8");
  assert.match(navigationCss, /\.eve-nav-link\.is-active/);
  assert.match(navigationCss, /\.eve-create-link/);
  assert.match(navigationCss, /@media \(max-width: 1099px\)/);
  assert.match(navigationCss, /html\.dark \.eve-sidebar/);
  assert.doesNotMatch(wizard, /kaggleCredentialsRef|credentialsForAction/);
});

test("Evechain account sessions renew while active and retain a bounded absolute expiry", async () => {
  const auth = await fs.readFile(path.join(root, "lib/account-auth.mjs"), "utf8");
  const migration = await fs.readFile(path.join(root, "migrations/0004_persistent_provider_connections.sql"), "utf8");
  const sessionRoute = await fs.readFile(path.join(root, "app/api/account/session/route.js"), "utf8");
  assert.match(auth, /SESSION_DURATION_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(auth, /SESSION_ABSOLUTE_DURATION_MS = 180 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(auth, /SESSION_TOUCH_INTERVAL_MS/);
  assert.match(auth, /getAccountSessionFromRequest/);
  assert.match(auth, /absolute_expires_at/);
  assert.match(migration, /absolute_expires_at/);
  assert.match(sessionRoute, /getAccountSessionFromRequest/);
});

test("deployment history is private to the owning Evechain account", async () => {
  const listRoute = await fs.readFile(path.join(root, "app/api/deployments/route.js"), "utf8");
  const detailRoute = await fs.readFile(path.join(root, "app/api/deployments/[id]/route.js"), "utf8");
  const migration = await fs.readFile(path.join(root, "migrations/0005_account_owned_deployments.sql"), "utf8");
  const panel = await fs.readFile(path.join(root, "app/components/deployment-center.tsx"), "utf8");
  assert.match(listRoute, /export async function GET/);
  assert.match(listRoute, /getAccountFromRequest/);
  assert.match(listRoute, /WHERE account_id=\?/);
  assert.match(listRoute, /progressFor/);
  assert.match(detailRoute, /WHERE id=\? AND account_id=\?/);
  assert.match(detailRoute, /deployment_events/);
  assert.match(migration, /ADD COLUMN account_id TEXT/);
  assert.match(migration, /deployments_account_created/);
  assert.match(panel, /Compiling Evechain Core/);
  assert.match(panel, /Setting up your RPC node/);
  assert.match(panel, /This node is live/);
  assert.ok(panel.includes('fetch("/api/deployments?limit=50"'));
});

test("connected infrastructure appears in Dashboard and Deployments and runs a real provider preflight", async () => {
  const listing = await fs.readFile(path.join(root, "app/api/deployments/route.js"), "utf8");
  const providerRegistry = await fs.readFile(path.join(root, "lib/cloud-providers.mjs"), "utf8");
  const dashboard = await fs.readFile(path.join(root, "app/components/dashboard-panel.tsx"), "utf8");
  const deployments = await fs.readFile(path.join(root, "app/components/deployment-center.tsx"), "utf8");
  const providerRoute = await fs.readFile(path.join(root, "app/api/providers/route.js"), "utf8");
  assert.match(listing, /listProviderConnections/);
  assert.match(listing, /connectedProviders:/);
  assert.match(listing, /presentConnectedProviders/);
  assert.match(listing, /inspectProvider\(providerId, credentials\)/);
  assert.match(listing, /getProviderConnectionCredential/);
  assert.match(listing, /provider_vm_lifecycle/);
  assert.match(listing, /noServerCreated: true/);
  assert.match(listing, /chargesIncurred: false/);
  assert.match(providerRegistry, /serverProvisioning: typeof provider\.createServer === "function"/);
  assert.match(providerRoute, /connected:Boolean\(connection\)/);
  assert.match(dashboard, /Connected providers/);
  assert.match(dashboard, /\/deployments\?provider=/);
  assert.match(deployments, /Connected infrastructure/);
  assert.match(deployments, /Run a node on /);
  assert.match(deployments, /Contacting /);
  assert.match(deployments, /Preflight only: no VM was created/);
});

test("Daytona connection UI auto-detects project keys and only sends explicit API overrides", async () => {
  const wizard = await fs.readFile(path.join(root, "app/components/deploy-wizard.tsx"), "utf8");
  assert.match(wizard, /useState<"auto" \| "v0" \| "v2">\("auto"\)/);
  assert.match(wizard, /option value="auto">Automatic/);
  assert.match(wizard, /version === "v0" \|\| version === "v2" \? version : "auto"/);
  assert.match(wizard, /daytonaApiVersion !== "auto" \? \{ apiVersion: daytonaApiVersion \} : \{\}/);
  assert.match(wizard, /Select v0 only when the project key was created with/);
});

test("Daytona direct OAuth uses device authorization and server-side encrypted flow storage", async () => {
  const helper = await fs.readFile(path.join(root, "lib/daytona-oauth.mjs"), "utf8");
  const start = await fs.readFile(path.join(root, "app/api/providers/daytona/oauth/start/route.js"), "utf8");
  const poll = await fs.readFile(path.join(root, "app/api/providers/daytona/oauth/poll/route.js"), "utf8");
  const migration = await fs.readFile(path.join(root, "migrations/0008_daytona_oauth_device_flows.sql"), "utf8");
  const wizard = await fs.readFile(path.join(root, "app/components/deploy-wizard.tsx"), "utf8");
  assert.match(helper, /device_authorization_endpoint/);
  assert.match(helper, /urn:ietf:params:oauth:grant-type:device_code/);
  assert.match(helper, /offline_access/);
  assert.match(helper, /encryptProviderSecret/);
  assert.match(helper, /urn:ietf:params:oauth:grant-type:token-exchange/);
  assert.match(helper, /subject_token_type/);
  assert.match(helper, /project_id/);
  assert.match(helper, /OAUTH_CREDENTIAL_PREFIX/);
  assert.doesNotMatch(helper, /createRestrictedProjectKey/);
  assert.match(helper, /saveProviderConnection/);
  assert.match(start, /requireSameOrigin/);
  assert.match(start, /getAccountFromRequest/);
  assert.match(poll, /requireSameOrigin/);
  assert.match(poll, /getAccountFromRequest/);
  assert.match(migration, /device_code_ciphertext/);
  assert.match(migration, /REFERENCES evechain_accounts\(id\) ON DELETE CASCADE/);
  assert.match(wizard, /Connect with Daytona/);
  assert.match(wizard, /verificationUriComplete/);
});
test("Daytona v0 organization keys and v2 project keys use their matching APIs", async () => {
  const provider = await fs.readFile(path.join(root, "lib/cloud-providers-extra.mjs"), "utf8");
  const route = await fs.readFile(path.join(root, "app/api/providers/daytona/sandboxes/route.js"), "utf8");
  assert.ok(provider.includes("https://app.daytona.io/api"));
  assert.ok(provider.includes("https://api.daytona.com"));
  assert.match(provider, /isDaytonaV2Key/);
  assert.ok(provider.includes('startsWith("dtn_")'));
  assert.match(provider, /getDaytonaV2CurrentApiKey/);
  assert.ok(provider.includes("/api-keys/current"));
  assert.match(provider, /Authorized Daytona organization/);
  assert.match(provider, /getDaytonaV0CurrentApiKey/);
  assert.match(provider, /listDaytonaOrganizations/);
  assert.match(provider, /X-Daytona-Organization-ID/);
  assert.match(provider, /sandboxClassAvailabilityError/);
  assert.match(provider, /canCreateSandbox/);
  assert.match(provider, /canDeleteSandbox/);
  assert.match(provider, /rejected this project key on both/);
  assert.match(provider, /introspectionUnavailable/);
  assert.match(provider, /read:images/);
  assert.match(provider, /write:sandboxes also allows sandbox secret mounts/);
  assert.match(route, /apiVersion/);
  assert.match(route, /imageCatalogError/);
  assert.match(route, /acknowledgeUsageBilling/);
  assert.match(route, /createSandbox/);
});
test("permanent VM deployment retains capacity checks while temporary node runtimes remain deployable", async () => {
  const workspace = await fs.readFile(path.join(root, "app/components/deploy-workspace.tsx"), "utf8");
  const route = await fs.readFile(path.join(root, "app/api/deployments/route.js"), "utf8");
  const daytonaRoute = await fs.readFile(path.join(root, "app/api/providers/daytona/node/route.js"), "utf8");
  const codespacesRoute = await fs.readFile(path.join(root, "app/api/providers/github-codespaces/deploy/route.js"), "utf8");
  const runtime = await fs.readFile(path.join(root, "lib/deployment-runtime.mjs"), "utf8");
  assert.match(workspace, /provider\.serverProvisioning === true/);
  assert.match(workspace, /\["daytona", "github-codespaces", "kaggle"\]\.includes\(provider\.id\)/);
  assert.match(workspace, /Deploy node on /);
  assert.match(workspace, /Deploy another/);
  assert.match(workspace, /Deployments in progress/);
  assert.match(workspace, /activeDeploymentItems\.map/);
  assert.match(workspace, /isDeploymentInProgress/);
  assert.match(workspace, /alreadyActive/);
  assert.doesNotMatch(workspace, /Boolean\(activeDeployment\)/);
  assert.doesNotMatch(route, /activeProviderDeployment/);
  assert.match(route, /if \(!provider\.serverProvisioning\)/);
  assert.match(route, /PROVIDER_VM_LIFECYCLE_NOT_IMPLEMENTED/);
  assert.match(route, /MINIMUM_NODE/);
  assert.match(route, /metrics\.vcpus < MINIMUM_NODE\.vcpus/);
  assert.match(route, /BILLING_ACKNOWLEDGEMENT_REQUIRED/);
  assert.match(daytonaRoute, /startDaytonaSandboxProcess/);
  assert.match(daytonaRoute, /temporary_runtime_node_jobs/);
  assert.match(codespacesRoute, /evechain_codespaces_node_jobs/);
  assert.match(runtime, /availableVmProviders/);
  assert.match(runtime, /nodeActivationEnabled/);
});

test("Daytona v0 and v2 expose persistent Linux compute with explicit usage acknowledgement", async () => {
  const provider = await fs.readFile(path.join(root, "lib/cloud-providers-extra.mjs"), "utf8");
  const route = await fs.readFile(path.join(root, "app/api/providers/daytona/sandboxes/route.js"), "utf8");
  const manager = await fs.readFile(path.join(root, "app/components/daytona-sandbox-manager.tsx"), "utf8");
  const catalogue = await fs.readFile(path.join(root, "lib/free-compute-catalog.mjs"), "utf8");
  assert.match(provider, /daytona: \{/);
  assert.match(provider, /https:\/\/app\.daytona\.io\/api/);
  assert.match(provider, /listDaytonaSnapshots/);
  assert.match(provider, /sandboxClass === "linux-vm"/);
  assert.match(provider, /snapshot\.regionIds\.some/);
  assert.match(provider, /listDaytonaLinuxVmRegions/);
  assert.match(provider, /available-sandbox-classes/);
  assert.match(provider, /vmQuotaRegions\.has\(regionId\)/);
  assert.match(provider, /no Linux VM sandbox-class quota in that region/);
  assert.match(provider, /organization has no Linux VM sandbox-class quota in that region/);
  assert.doesNotMatch(provider, /const DAYTONA_VM_SNAPSHOTS/);
  assert.match(provider, /autoPauseInterval: 60/);
  assert.match(provider, /async pauseSandbox/);
  assert.match(provider, /async deleteSandbox/);
  assert.match(provider, /write:sandboxes also allows sandbox secret mounts/);
  assert.match(route, /getDaytonaApiCredential/);
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /acknowledgeUsageBilling !== true/);
  assert.match(route, /confirmDelete !== true/);
  assert.match(route, /typeof body\.target !== "string"/);
  assert.match(manager, /Create persistent Linux VM/);
  assert.match(manager, /Available Linux VM snapshot/);
  assert.match(manager, /Region for this snapshot/);
  assert.match(manager, /selectedSnapshot\?\.snapshot/);
  assert.match(manager, /selectedRegion\?\.id/);
  assert.match(manager, /No active Linux VM snapshot is currently available/);
  assert.match(manager, /Linux VM quota is separate from container quota/);
  assert.match(manager, /Daytona advertises \$200 in free compute for new accounts/);
  assert.match(manager, /60-minute inactivity auto-pause/);
  assert.match(manager, /paused\/stopped VMs are not billed for vCPU\/RAM, but reserved disk remains billable/);
  assert.match(manager, /pauseSandbox/);
  assert.match(manager, /resumeSandbox/);
  assert.match(manager, /deleteSandbox/);
  assert.match(catalogue, /providerId: "daytona"/);
});

test("live readiness stays event-driven while real VM provisioning remains separate from Beta activation", async () => {
  const live = await fs.readFile(path.join(root, "app/api/live/route.js"), "utf8");
  const create = await fs.readFile(path.join(root, "app/api/deployments/route.js"), "utf8");
  const runtime = await fs.readFile(path.join(root, "lib/deployment-runtime.mjs"), "utf8");
  assert.match(live, /text\/event-stream/);
  assert.match(live, /deploymentCapabilities/);
  assert.match(create, /runProviderServerAction/);
  assert.match(create, /provider\.serverProvisioning/);
  assert.match(create, /acknowledgeBilling !== true/);
  assert.match(create, /BILLING_ACKNOWLEDGEMENT_REQUIRED/);
  assert.match(create, /MINIMUM_NODE/);
  assert.match(create, /waiting_for_beta_trust/);
  assert.match(create, /noServerCreated: true/);
  assert.match(create, /chargesIncurred: false/);
  assert.match(runtime, /nodeActivationEnabled/);
  assert.match(runtime, /betaBootstrapReady/);
  assert.match(create, /PROVIDER_VM_LIFECYCLE_NOT_IMPLEMENTED/);
  assert.match(create, /provider\.serverProvisioning/);
  assert.doesNotMatch(runtime, /vmProvisioningEnabled = false/);
});

test("account access presents email/password signup and optional Telegram phone verification", async () => {
  const page = await fs.readFile(path.join(root, "app/components/account-access.tsx"), "utf8");
  for (const phrase of ["Log in", "Sign up", "GitHub", "Google", "email and password", "/api/account/register", "/api/account/login", "/api/account/verify/phone", "/api/account/verify/complete", "Use Telegram instead (optional)", "You can create an account without Telegram"])
    assert.ok(page.includes(phrase), "account access must include " + phrase);
});

test("OAuth and contact verification use verified providers and Cloudflare Email Sending", async () => {
  const integration = await fs.readFile(path.join(root, "lib/account-integrations.mjs"), "utf8");
  const migration = await fs.readFile(path.join(root, "migrations/0003_account_identity_verification.sql"), "utf8");
  const webhook = await fs.readFile(path.join(root, "app/api/account/telegram/webhook/route.js"), "utf8");
  assert.match(integration, /GITHUB_OAUTH_CLIENT_ID/);
  assert.match(integration, /GOOGLE_OAUTH_CLIENT_ID/);
  assert.match(integration, /code_challenge_method/);
  assert.match(integration, /email_verified !== true/);
  assert.match(integration, /env\.EMAIL\.send/);
  assert.match(integration, /ACCOUNT_EMAIL_VERIFICATION_ENABLED/);
  assert.doesNotMatch(integration, /GMAIL_REFRESH_TOKEN|GMAIL_CLIENT_ID|gmail\.googleapis\.com/);
  assert.match(integration, /request_contact:true/);
  assert.match(integration, /ACCOUNT_VERIFICATION_PEPPER/);
  assert.match(integration, /name:"HMAC"/);
  assert.match(integration, /contact\.user_id/);
  assert.match(integration, /TELEGRAM_WEBHOOK_SECRET/);
  assert.match(webhook, /verifyTelegramWebhookSecret/);
  assert.match(migration, /evechain_account_identities/);
  assert.match(migration, /evechain_oauth_states/);
  assert.match(migration, /evechain_verifications/);
  assert.doesNotMatch(integration, /api\.twilio\.com|graph\.facebook\.com|api\.whatsapp\.com/i);
});

test("manual email/password registration is independent of email and Telegram verification", async () => {
  const auth = await fs.readFile(path.join(root, "lib/account-auth.mjs"), "utf8");
  const register = await fs.readFile(path.join(root, "app/api/account/register/route.js"), "utf8");
  const ui = await fs.readFile(path.join(root, "app/components/account-access.tsx"), "utf8");
  assert.match(auth, /export async function registerAccount/);
  assert.match(auth, /PBKDF2/);
  assert.match(auth, /emailVerified:false/);
  assert.doesNotMatch(auth, /Verify this email address with a one-time code/);
  assert.match(register, /registerAccount/);
  assert.doesNotMatch(register, /beginEmailVerification/);
  assert.match(ui, /Telegram phone verification is optional/);
  assert.match(ui, /You can create an account without Telegram/);
  assert.match(ui, /useState<Method>\("email"\)/);
  assert.match(ui, /Use Telegram instead \(optional\)/);
  assert.match(ui, /\/api\/account\/register/);
  assert.match(ui, /\/api\/account\/login/);
});

test("OAuth redirect handlers tolerate missing or non-array cookie values", async () => {
  const start = await fs.readFile(path.join(root, "app/api/account/oauth/[provider]/route.js"), "utf8");
  const callback = await fs.readFile(path.join(root, "app/api/account/oauth/[provider]/callback/route.js"), "utf8");
  for (const source of [start, callback]) {
    assert.match(source, /Array\.isArray\(cookies\)/);
    assert.match(source, /cookieValues\.length/);
    assert.doesNotMatch(source, /for \(const cookie of cookies\)/);
    assert.doesNotMatch(source, /Response\.redirect/);
  }
});

test("Kaggle session actions use the saved account credential and remain account protected", async () => {
  const route = await fs.readFile(path.join(root, "app/api/providers/kaggle/session/route.js"), "utf8");
  assert.match(route, /getAccountFromRequest/);
  assert.match(route, /const account = await getAccountFromRequest\(env\.DB, request\)/);
  assert.match(route, /if \(!account\)/);
  assert.match(route, /accountSchemaReady/);
  assert.match(route, /enforceRateLimit/);
  assert.match(route, /getProviderConnectionCredential\(env\.DB, env, account\.id, "kaggle"\)/);
  assert.match(route, /runProviderSessionAction\("kaggle", credentials, action, notebook\)/);
  assert.match(route, /readLimitedJson\(request, 24576\)/);
  assert.match(route, /Cache-Control.*no-store/);
  assert.match(route, /requireSameOrigin\(request\)/);
});


test("Eve Intelligence is a persistent multi-provider chat with account-scoped memory", async () => {
  const chat = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  const sidebar = await fs.readFile(path.join(root, "app/components/site-header.tsx"), "utf8");
  const route = await fs.readFile(path.join(root, "app/api/intelligence/chat/route.js"), "utf8");
  const sessions = await fs.readFile(path.join(root, "app/api/intelligence/sessions/route.js"), "utf8");
  const ai = await fs.readFile(path.join(root, "lib/eve-ai.mjs"), "utf8");
  const persona = await fs.readFile(path.join(root, "lib/eve-persona.mjs"), "utf8");
  const migration = await fs.readFile(path.join(root, "migrations/0009_eve_ai.sql"), "utf8");
  const worker = await fs.readFile(path.join(root, "wrangler.jsonc"), "utf8");
  const page = await fs.readFile(path.join(root, "app/search/page.tsx"), "utf8");
  const workspace = await fs.readFile(path.join(root, "app/search/workspace/page.tsx"), "utf8");

  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /getAccountFromRequest/);
  assert.match(route, /buildEveSystemPrompt/);
  assert.match(route, /runEveAI/);
  assert.match(route, /eve_ai_memories/);
  assert.match(route, /remember/i);
  assert.match(route, /forget/i);
  assert.match(ai, /DEFAULT_ORDER = \["gemini", "cloudflare"\]/);
  assert.doesNotMatch(ai, /grok|cohere/i);
  assert.doesNotMatch(chat, /New chat|Eve Intelligence connected|Recent Eve conversations|RECENT/);
  assert.match(chat, /sessionLocked/);
  assert.match(chat, /conversationId: sessionId/);
  assert.match(chat, /Close search session/);
  assert.match(chat, /api\/intelligence\/sessions/);
  assert.match(sidebar, /Session history/);
  assert.match(sidebar, /eve-intelligence-open-session/);
  assert.match(sessions, /INSERT INTO eve_ai_conversations/);
  assert.match(sessions, /INSERT INTO eve_ai_messages/);
  assert.match(route, /This Eve session is complete/);
  assert.doesNotMatch(chat, /Grok|Cohere/);
  assert.match(persona, /persistent AI intelligence of Evechain/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS eve_ai_conversations/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS eve_ai_memories/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS eve_ai_provider_usage/);
  assert.match(worker, /"binding": "AI"/);
  assert.match(worker, /"remote": true/);
  assert.match(page, /SearchPanel/);
  assert.match(workspace, /redirect/);
  assert.match(chat, /shouldAskEve/);
  assert.match(chat, /workspaceContext/);
  assert.match(route, /cleanWorkspaceContext/);
  assert.match(route, /formatWorkspaceContext/);
});
