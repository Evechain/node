import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = relative => fs.readFile(path.join(root, relative), "utf8");

test("Kaggle node runner retries transient DNS failures and reports network wait", async () => {
  const route = await read("app/api/providers/kaggle/node/route.js");
  const provider = await read("lib/cloud-providers-extra.mjs");

  assert.ok(route.includes("def open_with_network_retry(url, timeout, label):"));
  assert.match(route, /attempts = 12/);
  assert.match(route, /callback_attempts = 7/);
  assert.match(route, /for attempt in range\(1, callback_attempts \+ 1\):/);
  assert.ok(route.includes("urllib.request.Request(CONFIG['EVECHAIN_BOOTSTRAP_CALLBACK_URL']"));
  assert.ok(route.includes("/socket\\.gaierror|eai_again"));
  assert.match(route, /socket\.gaierror/);
  assert.match(route, /waiting_for_network/);
  assert.match(route, /network_unavailable/);
  assert.ok(route.includes("open_with_network_retry(CONFIG['EVECHAIN_NODE_BOOTSTRAP_SCRIPT_URL']"));
  assert.ok(provider.includes("enableInternet: true"));
  assert.ok(route.includes('const TEMPORARY_BOOTSTRAP_COMMIT = "d218b8ad18026aa64beacc1f98d8dbc067317b22"'));
  const bootstrap = await read("scripts/bootstrap-daytona-node.sh");
  assert.ok(bootstrap.includes("NETWORK_RETRY_ATTEMPTS=10"));
  assert.ok(bootstrap.includes('retry_network "download Rustup installer"'));
});

test("temporary runtime callbacks and Kaggle polling never write into Codespaces jobs", async () => {
  const kaggle = await read("app/api/providers/kaggle/node/route.js");
  const callback = await read("app/api/providers/temporary/node/callback/route.js");
  const workspace = await read("app/components/deploy-workspace.tsx");

  assert.ok(workspace.includes('item.provider === "kaggle"'));
  assert.ok(workspace.includes('item.status === "failed" && item.stage === "network_unavailable"'));
  assert.doesNotMatch(kaggle, /evechain_codespaces_node_jobs/);
  assert.doesNotMatch(callback, /evechain_codespaces_node_jobs/);
  assert.match(kaggle, /stage='session_status_retrying'/);
  assert.match(kaggle, /row\.status === "failed" && row\.stage === "network_unavailable"/);
  assert.match(kaggle, /'eai_again'/);
  assert.match(kaggle, /kaggle_dns_retry_1/);
  assert.match(kaggle, /retry_count<1/);
  assert.match(kaggle, /retryClaim\.meta\?\.changes/);
  assert.ok(kaggle.includes('"kaggle", credential, "createNodeRunner", {'));
  assert.match(kaggle, /bootstrap_token_hash=\?/);
  assert.match(kaggle, /buildKaggleRunnerConfig\(env, row\.job_id, callbackToken\)/);
  const migration = await read("migrations/0023_temporary_runtime_retry_count.sql");
  assert.match(migration, /ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0/);
  assert.ok(migration.includes("bc100f2c-5069-4e44-bf2c-833f008a36aa"));
  assert.match(migration, /SET stage = 'network_unavailable'/);
  assert.ok(callback.includes("provider IN ('daytona','kaggle')"));
  assert.ok(callback.includes("WHERE job_id=? AND provider=?"));
});

test("Kaggle respects its single batch CPU session and waits before retrying", async () => {
  const route = await read("app/api/providers/kaggle/node/route.js");
  const provider = await read("lib/cloud-providers-extra.mjs");
  const providerCore = await read("lib/cloud-providers.mjs");
  const workspace = await read("app/components/deploy-workspace.tsx");

  assert.match(provider, /async function listKaggleActiveSessions/);
  assert.match(provider, /GetKernelSessionStatus/);
  assert.match(provider, /sortBy: "DATE_RUN"/);
  assert.match(provider, /group: "PROFILE"/);
  assert.match(provider, /group: "COLLABORATION"/);
  assert.match(provider, /group: "RECENTLY_VIEWED"/);
  assert.match(provider, /nextPageToken/);
  assert.match(provider, /statusFailures/);
  assert.match(provider, /listingFailures/);
  assert.match(provider, /unidentifiedKernels/);
  assert.match(provider, /!\/(undefined\|null)\$\/i\.test\(resolvedSlug\)/);
  assert.match(provider, /unidentifiedCount: unidentifiedKernels\.length/);
  assert.match(provider, /const complete = !truncated/);
  assert.match(provider, /status === 404/);
  assert.match(provider, /kaggleBatchSlotError/);
  assert.match(provider, /KAGGLE_BATCH_SLOT_UNVERIFIED/);
  assert.match(provider, /KAGGLE_BATCH_CPU_SLOT_BUSY/);
  assert.match(provider, /accessible notebooks across/);
  assert.match(provider, /Eve will not create another notebook until the session check is conclusive/);
  assert.match(provider, /Kaggle does not expose a queryable session reference for these entries/);
  assert.match(provider, /providerMessage/);
  assert.match(provider, /stop one unused CPU batch session/);
  assert.match(provider, /listKaggleActiveSessions\(credentials, username\)/);
  assert.doesNotMatch(provider, /listKaggleActiveSessions\(credentials, username\)\.catch\(\(\) => \(\{ activeSessions: \[\] \}\)\)/);
  assert.ok(provider.includes("KernelsApiService/SaveKernel"));
  assert.ok(providerCore.includes('"listActiveSessions"'));
  assert.ok(provider.includes('manageSessionsUrl: "https://www.kaggle.com/code"'));
  assert.ok(route.includes('manageSessionsUrl: row.provider === "kaggle"'));
  assert.match(route, /stage='kaggle_compute_quota'/);
  assert.match(route, /listActiveSessions/);
  assert.match(route, /capacity\?\.complete !== true/);
  assert.match(route, /unidentifiedKernels/);
  assert.match(route, /private notebook placeholder/);
  assert.match(route, /No replacement notebook was submitted/);
  assert.match(route, /activeSessions\[0\]\.title/);
  assert.match(route, /const quotaRetryJob = jobs/);
  assert.match(route, /quotaRetryJob && row\.job_id === quotaRetryJob\.job_id/);
  assert.match(route, /const otherRunner = await env\.DB\.prepare/);
  assert.ok(route.includes("WHERE account_id=? AND provider='kaggle' AND job_id<>?"));
  assert.ok(route.includes("status IN ('queued','running','ready')"));
  assert.match(route, /const existingQuota = await env\.DB\.prepare/);
  const quotaMigration = await read("migrations/0024_kaggle_quota_queue_uniqueness.sql");
  assert.ok(quotaMigration.includes("CREATE UNIQUE INDEX IF NOT EXISTS temporary_runtime_node_jobs_one_kaggle_quota_per_account"));
  assert.ok(quotaMigration.includes("stage = 'kaggle_compute_quota'"));
  assert.doesNotMatch(route, /SET retry_count=1,bootstrap_token_hash/);
  assert.doesNotMatch(route, /retry_count=CASE WHEN \?='blocked'/);
  assert.doesNotMatch(route, /SET retry_count=0,status='blocked',stage='kaggle_compute_quota'/);
  assert.match(route, /kaggle_slot_retry_submitting/);
  assert.match(route, /quotaRetryCount >= 3/);
  assert.match(route, /15 \* 60000/);
  assert.match(route, /quota_retry_count=quota_retry_count\+1/);
  const quotaRetryMigration = await read("migrations/0025_kaggle_quota_retry_count.sql");
  assert.match(quotaRetryMigration, /ADD COLUMN quota_retry_count INTEGER NOT NULL DEFAULT 0/);
  assert.ok(route.includes("waitingForCompute: true"));
  assert.ok(!route.includes("waitingForCompute: true, error:"));
  assert.match(route, /freshSuffix/);
  assert.match(route, /resource_id=\?,bootstrap_token_hash=\?/);
  assert.match(workspace, /item\.status === "blocked" && item\.stage === "kaggle_compute_quota"/);
  assert.ok(workspace.includes('launchResult.job?.status === "blocked"'));
  assert.ok(workspace.includes('"Waiting for Kaggle compute"'));
  assert.ok(workspace.includes('item.provider === "kaggle" && item.status === "blocked" && item.stage === "kaggle_compute_quota"'));
  assert.ok(workspace.includes('"queued", "running", "ready", "blocked"'));
  assert.ok(workspace.includes("const quotaWaiting = launchResult?.job?.provider === \"kaggle\""));
  assert.ok(workspace.includes("Open Kaggle to stop an unused CPU session"));
});

test("temporary runtime status refreshes every active runner independently", async () => {
  const daytona = await read("app/api/providers/daytona/node/route.js");
  const kaggle = await read("app/api/providers/kaggle/node/route.js");

  for (const route of [daytona, kaggle]) {
    assert.match(route, /async function listJobs/);
    assert.match(route, /const activeJobs = jobs\.filter/);
    assert.ok(route.includes("activeJobs.slice(offset, offset + 5)"));
    assert.ok(route.includes("Promise.allSettled(batch.map"));
    assert.match(route, /return json\(\{ job: presentJob\(jobs\[0\] \|\| null\), jobs: jobs\.map\(presentJob\) \}\)/);
  }
});

test("deployment history prioritizes active jobs instead of hiding them behind newer completed rows", async () => {
  const route = await read("app/api/deployments/route.js");
  const workspace = await read("app/components/deploy-workspace.tsx");
  const center = await read("app/components/deployment-center.tsx");

  assert.match(route, /function deploymentListPriority/);
  assert.match(route, /deploymentListPriority\(left\) - deploymentListPriority\(right\)/);
  assert.match(workspace, /activeDeploymentItems\.map/);
  assert.match(workspace, /activeForProvider/);
  assert.match(workspace, /Deploy another/);
  assert.match(center, /deployments\.map/);
});
