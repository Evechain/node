import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { getProviderConnectionCredential } from "../../../../../lib/provider-connections.mjs";
import {
  actOnGitHubCodespace,
  createGitHubCodespace,
  getGitHubCodespace,
  listGitHubCodespaces,
  validateGitHubCodespacesToken
} from "../../../../../lib/github-codespaces.mjs";
import {
  getCodespacesJob,
  refreshExpiredCodespacesJob,
  recoverQueuedCodespaceAgent
} from "../../../../../lib/codespaces-recovery.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QUEUE_TTL_MS = 45 * 60 * 1000;
const EVECHAIN_REPOSITORY = "evechain/node";
const EVECHAIN_BRANCH = "main";

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

async function authorized(request, scope, maximum) {
  const { env } = getCloudflareContext();
  if (!await accountSchemaReady(env.DB)) throw fail("Evechain account storage is unavailable.", 503);
  const account = await getAccountFromRequest(env.DB, request);
  if (!account) throw fail("Sign in to Evechain before deploying a node.", 401);
  await enforceRateLimit(request, env.DB, scope, maximum);
  const credential = await getProviderConnectionCredential(env.DB, env, account.id, "github-codespaces");
  if (!credential) throw fail("Connect GitHub to Evechain once before deploying.", 409);
  return { env, account, credential };
}

function validCodespaceName(value) {
  const name = String(value || "").trim();
  if (!/^[a-z0-9-]{6,80}$/i.test(name)) throw fail("Choose one valid Evechain workspace.", 400);
  return name;
}

function normalizeBranch(value) {
  return String(value || "").replace(/^refs\/heads\//, "").trim();
}

function isEvechainWorkspace(codespace) {
  return String(codespace?.repository || "").toLowerCase() === EVECHAIN_REPOSITORY &&
    normalizeBranch(codespace?.branch) === EVECHAIN_BRANCH;
}

function lastUsedAt(codespace) {
  const value = Date.parse(String(codespace?.updatedAt || codespace?.createdAt || ""));
  return Number.isFinite(value) ? value : 0;
}

function preferredWorkspace(codespaces) {
  const candidates = (Array.isArray(codespaces) ? codespaces : []).filter(isEvechainWorkspace);
  const active = candidates.filter(item => String(item.status || "").toLowerCase() === "available");
  return [...(active.length ? active : candidates)]
    .sort((a, b) => lastUsedAt(b) - lastUsedAt(a))[0] || null;
}

function publicJob(row) {
  return {
    id: row.job_id,
    codespaceName: row.codespace_name,
    status: row.status,
    stage: row.stage,
    message: row.message,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function startCodespaceIfStopped(credential, codespace) {
  const state = String(codespace.status || "").toLowerCase();
  if (state === "shutdown") {
    return actOnGitHubCodespace(credential, "startSandbox", codespace.name);
  }
  if (["available", "starting", "creating", "provisioning", "queued", "stopping"].includes(state)) return codespace;
  throw fail(
    "GitHub reports this workspace as " + (state || "unavailable") + ". Eve could not start it automatically.",
    409
  );
}

async function loadVerifiedWorkspace(credential, requestedName) {
  if (requestedName) {
    const codespace = await getGitHubCodespace(credential, requestedName);
    if (!codespace) throw fail("GitHub did not return the selected Evechain workspace.", 404);
    if (!isEvechainWorkspace(codespace)) {
      throw fail("The selected workspace must use Evechain/node on main.", 422);
    }
    return { codespace, created: false };
  }

  const inventory = await listGitHubCodespaces(credential);
  const existing = preferredWorkspace(inventory);
  if (existing) return { codespace: existing, created: false };

  const profile = await validateGitHubCodespacesToken(credential);
  const stableDisplayName = "Evechain Node - " + String(profile.id).slice(-8);
  const previouslyCreated = inventory.find(item =>
    item.displayName === stableDisplayName && isEvechainWorkspace(item)
  );
  if (previouslyCreated) return { codespace: previouslyCreated, created: false };

  try {
    const created = await createGitHubCodespace(credential, {
      repository: EVECHAIN_REPOSITORY,
      ref: EVECHAIN_BRANCH,
      autoDeployNode: true,
      idleTimeoutMinutes: 30,
      displayName: stableDisplayName
    });
    if (!created?.sandbox?.name) throw fail("GitHub accepted the workspace request but returned no workspace name.", 502);
    return { codespace: created.sandbox, created: true };
  } catch (cause) {
    // Creation is deliberately not replayed after an ambiguous upstream error.
    // Check for the deterministic display name before reporting failure, so a
    // successful GitHub creation is reused rather than duplicated.
    const inventoryAfter = await listGitHubCodespaces(credential).catch(() => []);
    const found = inventoryAfter.find(item =>
      item.displayName === stableDisplayName && isEvechainWorkspace(item)
    );
    if (found) return { codespace: found, created: false };
    throw cause;
  }
}

export async function GET(request) {
  try {
    const { env, account, credential } = await authorized(request, "github-codespaces-deploy-status", 40);
    const requestedName = new URL(request.url).searchParams.get("codespaceName");
    let row = await getCodespacesJob(env, account.id, requestedName ? validCodespaceName(requestedName) : "");
    if (!row) row = await getCodespacesJob(env, account.id, "");
    if (!row) return json({ job: null });
    let current = await refreshExpiredCodespacesJob(env, row);
    if (current?.status === "queued") {
      current = await recoverQueuedCodespaceAgent(env, credential, current);
    }
    return json({ job: current ? publicJob(current) : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Deployment status could not be loaded.";
    return json({ error: message }, error.status || 503);
  }
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const { env, account, credential } = await authorized(request, "github-codespaces-deploy", 4);
    const length = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(length) && length > 4096) return json({ error: "The deployment request is too large." }, 413);
    const body = await request.json().catch(() => ({}));
    const requestedName = body.codespaceName ? validCodespaceName(body.codespaceName) : "";
    const createIfMissing = body.createIfMissing === true;

    if (!requestedName && !createIfMissing) {
      return json({ error: "Eve needs permission to prepare a workspace before deploying.", accepted: false }, 400);
    }
    if (createIfMissing && body.acknowledgeLifecycle !== true) {
      return json({
        error: "Confirm the temporary GitHub compute, possible usage charges and public forwarded ports before Eve creates or resumes a workspace.",
        code: "GITHUB_CODESPACES_LIFECYCLE_ACKNOWLEDGEMENT_REQUIRED",
        accepted: false
      }, 400);
    }

    const now = Date.now();
    await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='queue_expired',message=?,updated_at=? " +
      "WHERE account_id=? AND status='queued' AND expires_at<=?"
    ).bind(
      "This deployment request expired before an agent claimed it. Evechain closed the stale queue entry.",
      now, account.id, now
    ).run();

    const existingQuery = requestedName
      ? env.DB.prepare(
          "SELECT job_id,codespace_name,status,stage,message,created_at,updated_at,expires_at " +
          "FROM evechain_codespaces_node_jobs WHERE account_id=? AND codespace_name=? AND status IN ('queued','running','ready') " +
          "ORDER BY created_at DESC LIMIT 1"
        ).bind(account.id, requestedName)
      : env.DB.prepare(
          "SELECT job_id,codespace_name,status,stage,message,created_at,updated_at,expires_at " +
          "FROM evechain_codespaces_node_jobs WHERE account_id=? AND status IN ('queued','running','ready') " +
          "ORDER BY created_at DESC LIMIT 1"
        ).bind(account.id);
    const existing = await existingQuery.first();

    if (existing) {
      if (existing.status === "queued") {
        await env.DB.prepare(
          "UPDATE evechain_codespaces_node_jobs SET expires_at=MAX(expires_at,?),message=?,updated_at=? WHERE job_id=? AND status='queued'"
        ).bind(
          now + QUEUE_TTL_MS,
          "Eve is reusing the existing deployment request and checking its workspace automatically.",
          now,
          existing.job_id
        ).run();
        try {
          const current = await getGitHubCodespace(credential, existing.codespace_name);
          if (current) await startCodespaceIfStopped(credential, current);
        } catch {
          // The scheduled recovery worker will inspect the same job shortly.
        }
      }
      const refreshed = await getCodespacesJob(env, account.id, existing.codespace_name);
      return json({ accepted: true, job: publicJob(refreshed || existing), reused: true }, 202);
    }

    const profile = await validateGitHubCodespacesToken(credential);
    let codespace;
    let createdWorkspace = false;

    if (requestedName) {
      const loaded = await loadVerifiedWorkspace(credential, requestedName);
      codespace = loaded.codespace;
    } else {
      const loaded = await loadVerifiedWorkspace(credential, "");
      codespace = loaded.codespace;
      createdWorkspace = loaded.created;
    }

    if (!codespace?.name || !isEvechainWorkspace(codespace)) {
      throw fail("Eve could not verify an Evechain/node workspace on main.", 422);
    }

    const prepared = await startCodespaceIfStopped(credential, codespace);
    const workspaceState = String(prepared?.status || codespace.status || "").toLowerCase();
    const activeNow = workspaceState === "available" && !createdWorkspace;
    const jobId = crypto.randomUUID();
    const stage = activeNow ? "waiting_for_agent" : "starting_codespace";
    const message = createdWorkspace
      ? "Eve created your Evechain workspace. GitHub is preparing the runtime; the Core build will start after the deployment agent checks in."
      : activeNow
        ? "Eve verified your Evechain workspace and is connecting its deployment agent."
        : "Eve is resuming your Evechain workspace and starting its deployment agent automatically.";

    try {
      await env.DB.prepare(
        "INSERT INTO evechain_codespaces_node_jobs " +
        "(job_id,account_id,codespace_name,github_user_id,status,stage,message,created_at,updated_at,expires_at) " +
        "VALUES (?,?,?,?,?,?,?,?,?,?)"
      ).bind(
        jobId,
        account.id,
        validCodespaceName(codespace.name),
        profile.id,
        "queued",
        stage,
        message,
        now,
        now,
        now + QUEUE_TTL_MS
      ).run();
    } catch (error) {
      // Protect against two tabs submitting the same Codespace at once.
      // Independent Codespaces can now deploy concurrently for this account.
      const raced = await getCodespacesJob(env, account.id, codespace.name);
      if (raced && ["queued", "running", "ready"].includes(raced.status)) {
        return json({ accepted: true, job: publicJob(raced), reused: true }, 202);
      }
      throw error;
    }

    return json({
      accepted: true,
      reused: false,
      createdWorkspace,
      job: {
        id: jobId,
        codespaceName: codespace.name,
        status: "queued",
        stage,
        message,
        createdAt: now,
        updatedAt: now
      }
    }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Eve could not start the node deployment.";
    return json({ error: message, accepted: false }, error.status || 422);
  }
}
