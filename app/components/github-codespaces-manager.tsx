"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity, AlertTriangle, CheckCircle2, ExternalLink, LoaderCircle,
  RefreshCw, Server, ShieldCheck
} from "lucide-react";
import OperationOverlay from "./operation-overlay";

type Codespace = {
  id: string;
  name: string;
  displayName?: string;
  status: string;
  repository?: string;
  branch?: string;
  machineDisplayName?: string;
  webUrl?: string | null;
};

type DeploymentJob = {
  id: string;
  codespaceName: string;
  status: "queued" | "running" | "ready" | "blocked" | "failed";
  stage: string;
  message: string;
  createdAt?: number;
  updatedAt?: number;
};

function normalizeBranch(value: string | undefined) {
  return String(value || "").replace(/^refs\/heads\//, "").trim();
}

function isRunning(codespace: Codespace) {
  return String(codespace.status || "").toLowerCase() === "available";
}

function isEvechainWorkspace(codespace: Codespace) {
  return String(codespace.repository || "").toLowerCase() === "evechain/node" &&
    normalizeBranch(codespace.branch) === "main";
}

function agentAddress(codespaceName: string) {
  return "https://" + codespaceName + "-8787.app.github.dev";
}

function stageLabel(stage: string) {
  const labels: Record<string, string> = {
    waiting_for_agent: "Waiting for Codespace agent",
    starting_codespace: "Starting the Codespace",
    recovering_agent: "Recovering the deployment agent",
    agent_wake_retry: "Retrying agent startup",
    agent_not_started: "Agent could not be started",
    replacing_codespace: "Preparing a replacement workspace",
    agent_replacement_failed: "Replacement workspace could not be created",
    agent_reconnect_retry: "Reconnecting the deployment agent",
    agent_timeout: "Deployment agent timed out",
    queue_expired: "Deployment request expired",
    deployment_retry_wait: "Retrying the deployment",
    deployment_timeout: "Deployment stage timed out",
    deployment_attempts_exhausted: "Deployment retry limit reached",
    node_startup_timeout: "Node readiness timed out",
    preparing_runtime: "Preparing the node runtime",
    building_core: "Building Evechain Core",
    core_build_failed_retryable: "Core build failed · retrying",
    core_build_failed: "Core build failed",
    exposing_network_ports: "Opening forwarded network ports",
    verifying_beta_network: "Verifying the shared Beta network",
    starting_node: "Starting the non-signing node",
    node_process_started: "Node process started",
    node_online_syncing: "Node online · ledger sync continues",
    node_restarting: "Restoring the node process",
    node_starting: "Waiting for Core readiness",
    waiting_for_peers: "Waiting for peer connections",
    node_health_degraded: "Core health check needs attention",
    beta_trust_not_configured: "Beta network configuration required",
    beta_node_creation_failed_retryable: "Node creation failed · retrying",
    beta_node_creation_failed: "Node creation failed",
    node_state_missing_retryable: "Checking node state again",
    node_state_missing: "Node state was not created",
    node_not_running_retryable: "Retrying node startup",
    node_not_running: "Node did not remain running",
    deployment_failed: "Deployment failed"
  };
  return labels[stage] || String(stage || "working").replaceAll("_", " ");
}

export default function GitHubCodespacesManager({
  initialCodespaces = [],
  initialWarning = null
}: {
  initialCodespaces?: Codespace[];
  initialWarning?: string | null;
}) {
  const [codespaces, setCodespaces] = useState<Codespace[]>(initialCodespaces);
  const [catalogWarning, setCatalogWarning] = useState(initialWarning || "");
  const [selectedName, setSelectedName] = useState(() => {
    const active = initialCodespaces.filter(item => isRunning(item) && isEvechainWorkspace(item));
    const supported = initialCodespaces.filter(isEvechainWorkspace);
    return active.length === 1 ? active[0].name : supported.length === 1 ? supported[0].name : "";
  });
  const [acknowledgePublicPorts, setAcknowledgePublicPorts] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [job, setJob] = useState<DeploymentJob | null>(null);

  const selectedCodespace = useMemo(
    () => codespaces.find(item => item.name === selectedName) || null,
    [codespaces, selectedName]
  );
  const activeCodespaces = useMemo(
    () => codespaces.filter(isRunning),
    [codespaces]
  );
  const eligible = Boolean(selectedCodespace && isEvechainWorkspace(selectedCodespace));
  const terminalJob = Boolean(job && ["ready", "blocked", "failed"].includes(job.status));

  useEffect(() => {
    setCodespaces(initialCodespaces);
    setCatalogWarning(initialWarning || "");
    setSelectedName(current => {
      if (current && initialCodespaces.some(item => item.name === current && isEvechainWorkspace(item))) return current;
      const active = initialCodespaces.filter(item => isRunning(item) && isEvechainWorkspace(item));
      const supported = initialCodespaces.filter(isEvechainWorkspace);
      return active.length === 1 ? active[0].name : supported.length === 1 ? supported[0].name : "";
    });
  }, [initialCodespaces, initialWarning]);

  useEffect(() => {
    let active = true;
    fetch("/api/providers/github-codespaces/deploy", {
      cache: "no-store",
      headers: { accept: "application/json" }
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Saved deployment status could not be restored.");
      if (!active || !data.job) return;
      setJob(data.job as DeploymentJob);
      setSelectedName(data.job.codespaceName);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "Saved deployment status could not be restored.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedName) return;
    let active = true;
    fetch("/api/providers/github-codespaces/deploy?codespaceName=" + encodeURIComponent(selectedName), {
      cache: "no-store",
      headers: { accept: "application/json" }
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Deployment status could not be loaded.");
      if (active) setJob(data.job || null);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "Deployment status could not be loaded.");
    });
    return () => { active = false; };
  }, [selectedName]);

  async function refresh() {
    setRefreshing(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/github-codespaces/codespaces", {
        cache: "no-store",
        headers: { accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "GitHub Codespaces could not be verified.");
      const inventory = Array.isArray(data.sandboxes) ? data.sandboxes as Codespace[] : [];
      setCodespaces(inventory);
      setCatalogWarning("");
      setSelectedName(current => {
        if (current && inventory.some(item => item.name === current && isEvechainWorkspace(item))) return current;
        const active = inventory.filter(item => isRunning(item) && isEvechainWorkspace(item));
        const supported = inventory.filter(isEvechainWorkspace);
        return active.length === 1 ? active[0].name : supported.length === 1 ? supported[0].name : "";
      });
      setNotice("GitHub authorization is valid. Evechain refreshed the Codespaces inventory.");
      window.dispatchEvent(new Event("evechain-provider-connections-changed"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "GitHub Codespaces could not be verified.");
    } finally {
      setRefreshing(false);
    }
  }

  async function deployNode() {
    if (!selectedCodespace || !eligible || !acknowledgePublicPorts || deploying) return;
    setDeploying(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/github-codespaces/deploy", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ codespaceName: selectedCodespace.name }),
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.activeJob) setJob(data.activeJob as DeploymentJob);
        throw new Error(data.error || "Evechain could not start the Codespaces deployment.");
      }
      setJob(data.job as DeploymentJob);
      setNotice("Deployment request accepted. Evechain will wake the selected workspace and recover its agent automatically.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Codespaces deployment could not be started.");
    } finally {
      setDeploying(false);
    }
  }

  useEffect(() => {
    if (!job || terminalJob) return;
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch(
          "/api/providers/github-codespaces/deploy?codespaceName=" + encodeURIComponent(job.codespaceName),
          { cache: "no-store", headers: { accept: "application/json" } }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Deployment status could not be refreshed.");
        if (active && data.job) {
          setJob(data.job as DeploymentJob);
          if (data.job.codespaceName !== job.codespaceName) {
            setSelectedName(data.job.codespaceName);
            void refresh().then(() => setSelectedName(data.job.codespaceName));
          }
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Deployment status could not be refreshed.");
      }
    };
    const timer = window.setInterval(() => { void poll(); }, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [job?.id, job?.codespaceName, job?.status, job?.updatedAt, terminalJob]);

  const overlayBusy = refreshing || deploying;
  const overlayStatus = overlayBusy ? "running" : error ? "error" : notice ? "success" : null;

  return (
    <>
      <OperationOverlay
        status={overlayStatus}
        title={refreshing
          ? "Verifying GitHub Codespaces"
          : deploying
            ? "Starting Evechain node deployment"
            : error
              ? "Evechain needs your attention"
              : "GitHub connection verified"}
        message={refreshing
          ? "I'm checking your connected GitHub account and active Codespaces."
          : deploying
            ? "I'm sending one deployment request to the selected Codespace."
            : error || notice}
        onDismiss={() => { setError(""); setNotice(""); }}
      />
      <section className="mt-6 border-y border-slate-200 py-5" aria-labelledby="github-codespaces-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">GitHub deployment</p>
            <h3 id="github-codespaces-title" className="mt-1 text-base font-semibold text-slate-950">Deploy to one Codespace</h3>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">Choose one Evechain/node Codespace on main. When you press Deploy, Evechain can resume the workspace and recover its startup agent automatically. No terminal command is required.</p>
          </div>
          <button type="button" onClick={() => void refresh()} disabled={refreshing || deploying} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""}/> Refresh
          </button>
        </div>

        <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-700" role="status">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-700"/>
          <span>GitHub authorization is verified through the saved OAuth connection. {codespaces.length} Codespace{codespaces.length === 1 ? "" : "s"} found; {activeCodespaces.length} currently running.</span>
        </div>

        {catalogWarning ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5" role="status">
            <p className="text-xs font-semibold text-slate-900">GitHub is connected, but Codespaces inventory is temporarily unavailable</p>
            <p className="mt-1 break-words text-[11px] leading-5 text-slate-700">{catalogWarning}</p>
          </div>
        ) : null}

        {codespaces.length ? (
          <div className="mt-5 divide-y divide-slate-100 border-y border-slate-100">
            {codespaces.map(item => {
              const running = isRunning(item);
              const supported = isEvechainWorkspace(item);
              const checked = selectedName === item.name;
              return (
                <label key={item.name} className={"flex cursor-pointer items-start gap-3 py-4 " + (!running ? "opacity-80" : "")}>
                  <input
                    type="radio"
                    name="evechain-codespace-target"
                    value={item.name}
                    checked={checked}
                    disabled={!supported || Boolean(job && !terminalJob)}
                    onChange={() => {
                      setSelectedName(item.name);
                      setJob(null);
                      setError("");
                      setNotice("");
                    }}
                    className="mt-1 size-4 shrink-0 accent-slate-900"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="break-all text-xs font-semibold text-slate-950">{item.displayName || item.name}</strong>
                      <span className={"rounded-full px-2 py-0.5 text-[9px] font-semibold " + (running ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500")}>{running ? "RUNNING" : String(item.status || "UNKNOWN").toUpperCase()}</span>
                    </span>
                    <span className="mt-1 block break-all text-[10px] text-slate-500">{item.repository || "Repository unavailable"}{item.branch ? " · " + normalizeBranch(item.branch) : ""}{item.machineDisplayName ? " · " + item.machineDisplayName : ""}</span>
                    <span className="mt-1 block text-[10px] text-slate-600">{supported ? (running ? "Evechain deployment workspace" : "Evechain can resume this workspace automatically") : "Use Evechain/node on main for the automatic node deployment agent."}</span>
                  </span>
                  {item.webUrl ? <a href={item.webUrl} target="_blank" rel="noreferrer" onClick={event => event.stopPropagation()} className="inline-flex min-h-8 shrink-0 items-center gap-1 text-[10px] font-semibold text-slate-600 underline underline-offset-2">Open <ExternalLink size={10}/></a> : null}
                </label>
              );
            })}
          </div>
        ) : (
          <div className="mt-5 border-y border-slate-100 py-6 text-center">
            <Server size={20} className="mx-auto text-slate-400"/>
            <p className="mt-2 text-xs font-semibold text-slate-800">No Codespaces found yet</p>
            <p className="mt-1 text-[11px] leading-5 text-slate-500">Create one Codespace from Evechain/node on main. Evechain will resume it and start the deployment agent when you submit a deployment request.</p>
            <a href="https://github.com/codespaces" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 underline underline-offset-2">Open GitHub Codespaces <ExternalLink size={12}/></a>
          </div>
        )}

        <div className="mt-5 rounded-xl bg-slate-50 p-3.5">
          <p className="flex items-center gap-2 text-xs font-semibold text-slate-900"><AlertTriangle size={14}/> Temporary runtime and public networking</p>
          <p className="mt-1 text-[11px] leading-5 text-slate-600">GitHub can stop a Codespace after inactivity and enforces a 12-hour active lifetime. Deploying requests public visibility for the Node Agent, RPC and P2P forwarded ports so external peers can attempt to connect. GitHub organization policy or its forwarding network may still prevent inbound P2P connectivity.</p>
          <label className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-slate-700">
            <input type="checkbox" checked={acknowledgePublicPorts} onChange={event => setAcknowledgePublicPorts(event.target.checked)} className="mt-1 size-4 shrink-0 accent-slate-900"/>
            <span>I understand these forwarded ports will be requested as Public, that anyone with their URLs may access them, and that GitHub controls Codespace uptime and billing.</span>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void deployNode()} disabled={!eligible || !acknowledgePublicPorts || deploying || refreshing || Boolean(job && !terminalJob)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40">
            {deploying ? <LoaderCircle size={14} className="animate-spin"/> : <Activity size={14}/>}
            Deploy node on GitHub Codespaces
          </button>
          {selectedCodespace && !eligible ? <span className="text-[10px] text-amber-800">Select a running Evechain/node Codespace on main.</span> : null}
          {job && terminalJob ? <button type="button" onClick={() => setJob(null)} className="min-h-9 text-xs font-semibold text-slate-600 underline underline-offset-2">Dismiss deployment result</button> : null}
        </div>

        {job ? (
          <div className="mt-5 border-t border-slate-100 pt-4" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-900">Evechain deployment</p>
              <span className={"rounded-full px-2 py-1 text-[9px] font-bold " + (
                job.status === "ready" ? "bg-emerald-50 text-emerald-800"
                : job.status === "blocked" || job.status === "failed" ? "bg-amber-50 text-amber-900"
                : "bg-slate-100 text-slate-700"
              )}>{job.status.toUpperCase()}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-[11px] font-medium text-slate-700">
              {job.status === "queued" || job.status === "running" ? <LoaderCircle size={13} className="animate-spin"/> : job.status === "ready" ? <CheckCircle2 size={13} className="text-emerald-700"/> : <AlertTriangle size={13} className="text-amber-700"/>}
              {stageLabel(job.stage)}
            </div>
            <p className="mt-2 text-[11px] leading-5 text-slate-600">{job.message}</p>
            {job.status === "queued" ? <p className="mt-2 text-[10px] leading-5 text-slate-500">Evechain is keeping the selected workspace available and automatically recovering its agent. You do not need to run terminal commands.</p> : null}
            {job.status === "running" ? <p className="mt-2 text-[10px] leading-5 text-slate-500">This job is running inside your Codespace. GitHub must keep the workspace active for the build and node process to continue.</p> : null}
            {job.status === "blocked" ? <p className="mt-2 text-[10px] leading-5 text-amber-900">The Core build may have completed, but Evechain did not create a shared Beta node because canonical network trust settings are missing or invalid.</p> : null}
            {job.status === "failed" ? <p className="mt-2 text-[10px] leading-5 text-amber-900">The Codespace could not complete deployment. Open its terminal to inspect the bootstrap log, then retry after resolving the reported issue.</p> : null}
            <div className="mt-3 flex flex-wrap gap-3">
              <Link href="/deployments?tab=deployments" className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-blue-700 underline underline-offset-2">View in Deployments <ExternalLink size={11}/></Link>
              <a href={"/console?agent=" + encodeURIComponent(agentAddress(job.codespaceName))} className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-700 underline underline-offset-2">Open Node Console <ExternalLink size={11}/></a>
              {selectedCodespace?.webUrl ? <a href={selectedCodespace.webUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-700 underline underline-offset-2">Open Codespace terminal <ExternalLink size={11}/></a> : null}
            </div>
            <p className="mt-3 rounded-lg bg-slate-50 p-3 text-[10px] leading-5 text-slate-600">First-time Console setup: in the Codespace terminal run <code className="rounded bg-white px-1.5 py-0.5 font-mono text-slate-800">cat ~/.config/evechain-node/setup-token</code>, then paste the one-time token into the Console setup screen and create your administrator password. The token stays inside the Codespace and is removed from the Agent environment after setup.</p>
          </div>
        ) : null}
        <p className="mt-4 text-[10px] leading-5 text-slate-500">Evechain never creates a Codespace here. It verifies the one you started, queues one deployment for that workspace and waits for its local agent to build Core after you tap Deploy.</p>
      </section>
    </>
  );
}
