import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("Deployment history tolerates missing optional provider-job tables", async () => {
  const route = await fs.readFile(path.join(root, "app/api/deployments/route.js"), "utf8");
  assert.ok(route.includes("if (/no such table:\\s*temporary_runtime_node_jobs/i.test(message))"));
  assert.ok(route.includes("if (/no such table:\\s*evechain_codespaces_node_jobs/i.test(message))"));
});

test("Deploy workspace stays responsive and keeps operational details concise", async () => {
  const source = await fs.readFile(path.join(root, "app/components/deploy-workspace.tsx"), "utf8");

  assert.match(source, /grid-cols-2 gap-3 xl:grid-cols-4/);
  assert.match(source, /sm:grid-cols-2/);
  assert.match(source, /xl:grid-cols-\[minmax\(0,1\.55fr\)_minmax\(290px,\.85fr\)\]/);
  assert.match(source, /min-w-0/);
  assert.match(source, /min-h-10/);
  assert.match(source, /rounded-3xl bg-gradient-to-br/);
  assert.match(source, /text-ellipsis|truncate/);
  assert.match(source, /Launch checks/);
  assert.match(source, /Recent deployments/);
  assert.match(source, /Deployments in progress/);
  assert.match(source, /activeDeploymentItems\.map/);
  assert.match(source, /function isDeploymentInProgress\(item: Deployment\)/);
  assert.match(source, /Deploy another/);
  assert.doesNotMatch(source, /Boolean\(activeDeployment\)/);
  assert.match(source, /alreadyActive/);
  assert.match(source, /Every connected runtime of this type already has a node deployment/);
  assert.match(source, /setSelectedRuntimeId\(selected \?/);
  assert.match(source, /requestKey/);
  assert.match(source, /setIdempotencyKey\(crypto\.randomUUID\(\)\)/);
  assert.match(source, /activeForProvider/);
  assert.match(source, /function providerKind\(provider: Provider\)/);
  const wizard = await fs.readFile(path.join(root, "app/components/deploy-wizard.tsx"), "utf8");
  const directory = await fs.readFile(path.join(root, "app/components/free-vps-directory.tsx"), "utf8");
  assert.match(wizard, /ProviderSetupSteps/);
  assert.match(wizard, /provider-setup-steps/);
  assert.match(wizard, /provider-verification-facts/);
  assert.match(wizard, /provider-data-table/);
  assert.match(wizard, /provider-summary-grid/);
  assert.match(directory, /provider-catalog-grid/);
  assert.match(directory, /provider-catalog-card/);
  assert.match(directory, /provider-catalog-terms/);

  assert.doesNotMatch(source, /Live provider connections and node launch readiness/);
  assert.doesNotMatch(source, /Run a live launch check against an account you connected/);
  assert.doesNotMatch(source, /Temporary sessions\. Persistent node uptime is not guaranteed/);
  assert.doesNotMatch(source, /Latest account activity/);

  assert.match(source, /\/api\/providers/);
  assert.ok(source.includes("/api/deployments?limit=50"));
  assert.match(source, /\/api\/deployment\/capabilities/);
  assert.match(source, /setInterval\(\(\) => void loadWorkspace\(true\), 20000\)/);
  assert.match(source, /noServerCreated/);
  assert.match(source, /chargesIncurred/);
});

test("EVE operation feedback uses a draggable intelligence sheet and embedded diagnostic copy field", async () => {
  const overlay = await fs.readFile(path.join(root, "app/components/operation-overlay.tsx"), "utf8");
  const styles = await fs.readFile(path.join(root, "app/globals.css"), "utf8");
  const deploymentCenter = await fs.readFile(path.join(root, "app/components/deployment-center.tsx"), "utf8");

  assert.ok(deploymentCenter.includes("/api/deployments?limit=50"));
  assert.ok(deploymentCenter.includes("renderTemporaryRuntimeDeploymentCard"));
  assert.ok(deploymentCenter.includes("TEMPORARY_RUNTIME_STEPS"));
  assert.ok(deploymentCenter.includes("overviewDeploymentItems.map(renderDeploymentCard)"));
  assert.match(deploymentCenter, /activeRuntimeProviders/);
  assert.match(deploymentCenter, /api\/providers\/daytona\/node/);
  assert.match(deploymentCenter, /api\/providers\/kaggle\/node/);
  assert.match(overlay, /eve-operation-sheet-expanded/);
  assert.match(overlay, /eve-operation-sheet-collapsed/);
  assert.match(overlay, /onPointerDown={beginDrag}/);
  assert.match(overlay, /onPointerMove={moveDrag}/);
  assert.match(overlay, /onPointerUp={endDrag}/);
  assert.match(overlay, /DRAG UP TO EXPAND/);
  assert.match(overlay, /variant === "intelligence"/);
  assert.match(overlay, /eve-generation-preview/);
  assert.match(overlay, /eve-generation-shimmer/);
  assert.match(overlay, /eve-operation-spinner/);
  assert.match(overlay, /eve-spinner-orbit-outer/);
  assert.match(overlay, /eve-spinner-orbit-inner/);
  assert.match(overlay, /aria-label="EVE is working"/);
  assert.doesNotMatch(overlay, /LoaderCircle|animate-spin/);
  assert.match(overlay, /eve-error-field/);
  assert.match(overlay, /EveIntelligenceInsight/);
  assert.match(overlay, /kind=\{insightKind \|\| "error"\}/);
  assert.match(overlay, /kind=\{insightKind \|\| "success"\}/);
  assert.match(overlay, /aria-label="Copy complete error details"/);
  assert.match(overlay, /variant = "standard"/);
  assert.match(overlay, /intelligenceMode \? "EVE INTELLIGENCE" : "EVE OPERATIONS"/);
  assert.match(overlay, /<Bot size=\{25\} strokeWidth=\{1\.7\}/);
  assert.doesNotMatch(overlay, /eve-intelligence-orbit|eve-intelligence-visual|toast-progress-fill|Operation in progress/);
  const search = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  assert.match(search, /<OperationOverlay\s+variant="intelligence"/);
  assert.match(search, /status=\{webResearchBusy \|\| \(eveBusy && !chatMessages\.some/);

  const pageLoader = await fs.readFile(path.join(root, "app/components/evechain-loader.tsx"), "utf8");
  const routeLoading = await fs.readFile(path.join(root, "app/loading.tsx"), "utf8");
  const dashboard = await fs.readFile(path.join(root, "app/components/dashboard-panel.tsx"), "utf8");
  const deploy = await fs.readFile(path.join(root, "app/components/deploy-workspace.tsx"), "utf8");
  const deployments = await fs.readFile(path.join(root, "app/components/deployment-center.tsx"), "utf8");
  const wizard = await fs.readFile(path.join(root, "app/components/deploy-wizard.tsx"), "utf8");
  const providerConnections = await fs.readFile(path.join(root, "app/components/provider-connections-panel.tsx"), "utf8");
  assert.match(pageLoader, /LoaderCircle/);
  assert.doesNotMatch(pageLoader, /evechain-mark\.svg|evechain-loading-orbit/);
  assert.match(routeLoading, /Loading page…/);
  assert.doesNotMatch(dashboard, /status=\{error \? "error" : loading \|\| refreshing \? "running"/);
  assert.doesNotMatch(deploy, /status=\{loading \|\| creatingDeployment/);
  assert.doesNotMatch(deployments, /activePreflight \|\| loading \|\| refreshing/);
  assert.doesNotMatch(wizard, /status=\{catalogLoading \|\| loading/);
  assert.doesNotMatch(providerConnections, /status=\{busy \|\| loading/);
  assert.match(wizard, /EveIntelligenceInsight/);
  assert.match(wizard, /providerCheckIssue/);
  assert.match(wizard, /stage: providerCheckIssue \? "failed" : selected\.connected \? "connected" : "setup"/);
  assert.doesNotMatch(wizard, /inspection: result \?/);

  assert.match(styles, /@keyframes eve-sheet-arrive/);
  assert.match(styles, /@keyframes eve-spinner-orbit/);
  assert.match(styles, /@keyframes eve-spinner-core-breathe/);
  assert.match(styles, /@keyframes eve-generation-sweep/);
  assert.match(styles, /\.eve-operation-sheet-expanded/);
  assert.match(styles, /\.eve-error-field/);
  assert.match(styles, /\.provider-setup-steps/);
  assert.match(styles, /\.provider-catalog-grid/);
  assert.match(styles, /\.provider-data-table/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});

test("EVE Intelligence uses a restrained neutral visual system for search and operation states", async () => {
  const overlay = await fs.readFile(path.join(root, "app/components/operation-overlay.tsx"), "utf8");
  const styles = await fs.readFile(path.join(root, "app/globals.css"), "utf8");

  assert.doesNotMatch(overlay, /tone\.accent|h-1 " \+ tone\.accent/);
  assert.doesNotMatch(overlay, /border-rose-|text-rose-|bg-rose-|border-emerald-|text-emerald-|bg-emerald-/);
  assert.match(overlay, /border-slate-200 dark:border-slate-800/);
  assert.match(styles, /EVE Intelligence visual refinement — restrained graphite/);
  assert.match(styles, /eve-intelligence-filter\.is-active \{ border-color: #d6dbe0/);
  assert.match(styles, /eve-generation-preview/);
  assert.match(styles, /eve-error-field/);
});

test("Codespaces deployment details show a stage-aware roadmap with completed checkpoints", async () => {
  const source = await fs.readFile(path.join(root, "app/components/deployment-center.tsx"), "utf8");

  assert.match(source, /const CODESPACES_ROADMAP = \[/);
  assert.match(source, /Deployment roadmap/);
  assert.match(source, /completedRoadmapCount/);
  assert.match(source, /complete \? CheckCircle2/);
  assert.match(source, /codespacesStageLabel\(deployment\.stage \|\| ""\)/);
  assert.ok(!source.includes('Current stage</p><p className="mt-1 text-[11px] font-medium text-slate-700">{deployment.stage || "—"}</p>'));

  for (const stage of [
    "waiting_for_agent",
    "notebook_submitted",
    "notebook_running",
    "preparing_runtime",
    "fetching_sources",
    "building_core",
    "exposing_network_ports",
    "port_visibility_manual",
    "verifying_beta_network",
    "beta_trust_not_configured",
    "creating_node_identity",
    "node_process_started",
    "waiting_for_peers",
    "node_online_syncing"
  ]) {
    assert.ok(source.includes(stage), `Expected the deployment roadmap to recognize stage: ${stage}`);
  }
});

