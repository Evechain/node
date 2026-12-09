"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle, CheckCircle2, Copy, ExternalLink, LoaderCircle,
  Play, Plus, RefreshCw, Square, Trash2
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
  createdAt?: string | null;
  updatedAt?: string | null;
  agentStatus?: "checking" | "online" | "unreachable";
};

function stateLabel(value: string) {
  return String(value || "unknown").replaceAll("_", " ").replace(/^./, part => part.toUpperCase());
}

function agentAddress(codespace: Codespace) {
  return "https://" + codespace.name + "-8787.app.github.dev";
}

function installCommand(codespace: Codespace) {
  const isEvechainMain = (codespace.repository || "").toLowerCase() === "evechain/node" &&
    (codespace.branch || "").toLowerCase() === "main";
  if (isEvechainMain) return "git pull --ff-only origin main && bash scripts/bootstrap-codespaces-node.sh install";
  return 'mkdir -p "$HOME/.local/share/evechain-node" && if [ ! -d "$HOME/.local/share/evechain-node/source/.git" ]; then git clone --depth 1 https://github.com/Evechain/node.git "$HOME/.local/share/evechain-node/source"; fi && bash "$HOME/.local/share/evechain-node/source/scripts/bootstrap-codespaces-node.sh" install';
}

function publicNetworkCommand(codespace: Codespace) {
  const isEvechainMain = (codespace.repository || "").toLowerCase() === "evechain/node" &&
    (codespace.branch || "").toLowerCase() === "main";
  return isEvechainMain
    ? "bash scripts/bootstrap-codespaces-node.sh public-network"
    : 'bash "$HOME/.local/share/evechain-node/source/scripts/bootstrap-codespaces-node.sh" public-network';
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
  const [repository, setRepository] = useState("Evechain/node");
  const [ref, setRef] = useState("main");
  const [idleTimeout, setIdleTimeout] = useState("30");
  const [acknowledge, setAcknowledge] = useState(false);
  const [copyMessage, setCopyMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function probeAgents(items: Codespace[]) {
    const checked = await Promise.all(items.map(async item => {
      const isNodeWorkspace = (item.repository || "").toLowerCase() === "evechain/node" && item.branch === "main";
      if (!isNodeWorkspace || !/available|running/i.test(item.status)) return { ...item, agentStatus: undefined };
      try {
        const response = await fetch(agentAddress(item) + "/api/healthz", {
          cache: "no-store",
          mode: "cors",
          credentials: "omit",
          signal: AbortSignal.timeout(5000)
        });
        const health = await response.json().catch(() => ({}));
        return {
          ...item,
          agentStatus: response.ok && health.service === "evechain-node-agent" && health.apiVersion === 1
            ? "online" as const
            : "unreachable" as const
        };
      } catch {
        return { ...item, agentStatus: "unreachable" as const };
      }
    }));
    setCodespaces(current => current.map(item => checked.find(candidate => candidate.id === item.id) || item));
  }

  const automaticBootstrapAvailable = repository.trim().toLowerCase() === "evechain/node" &&
    ref.trim() === "main";

  async function copyCommand(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage(label + " copied.");
    } catch {
      setError("Clipboard access is blocked in this browser. Select and copy the command manually.");
    }
  }

  useEffect(() => {
    setCodespaces(initialCodespaces);
    setCatalogWarning(initialWarning || "");
    void probeAgents(initialCodespaces);
  }, [initialCodespaces, initialWarning]);

  async function refresh() {
    setBusy("refresh");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/github-codespaces/codespaces", {
        cache: "no-store",
        headers: { accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "GitHub Codespaces could not be refreshed.");
      const inventory = Array.isArray(data.sandboxes) ? data.sandboxes as Codespace[] : [];
      setCodespaces(inventory.map(item => ({ ...item, agentStatus: "checking" as const })));
      void probeAgents(inventory);
      setCatalogWarning("");
      setNotice("GitHub Codespaces inventory refreshed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "GitHub Codespaces could not be refreshed.");
    } finally {
      setBusy("");
    }
  }

  async function act(action: "createSandbox" | "startSandbox" | "stopSandbox" | "deleteSandbox", codespace?: Codespace) {
    if (action === "createSandbox" && !acknowledge) {
      setError("Confirm the temporary Codespaces lifetime and GitHub billing terms first.");
      return;
    }
    if (action === "deleteSandbox" && (!codespace || !window.confirm("Permanently delete Codespace " + codespace.name + "?"))) return;
    const key = action === "createSandbox" ? "create" : action + ":" + (codespace?.id || "");
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/github-codespaces/codespaces", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          action,
          repository: action === "createSandbox" ? repository.trim() : undefined,
          ref: action === "createSandbox" ? ref.trim() : undefined,
          idleTimeoutMinutes: action === "createSandbox" ? Number(idleTimeout) : undefined,
          acknowledgeLifecycle: action === "createSandbox" && acknowledge,
          autoDeployNode: action === "createSandbox" && automaticBootstrapAvailable,
          codespaceName: codespace?.id,
          confirmDelete: action === "deleteSandbox"
        }),
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "GitHub Codespaces operation failed.");

      if (action === "createSandbox" && data.result?.sandbox?.id) {
        const created = data.result.sandbox as Codespace;
        setCodespaces(current => [created, ...current.filter(item => item.id !== created.id)]);
        setAcknowledge(false);
        setNotice(data.result.nodeBootstrap === "automatic"
          ? "Evechain configured the Codespace. Open it in GitHub; the Dev Container will build Core and start the Node Agent."
          : "GitHub created the Codespace. Use the Evechain bootstrap command shown below to install the node runtime.");
      } else if (action === "deleteSandbox" && data.result?.deleted) {
        setCodespaces(current => current.filter(item => item.id !== data.result.id));
        setNotice("Codespace deleted.");
      } else if (data.result?.id) {
        setCodespaces(current => [data.result, ...current.filter(item => item.id !== data.result.id)]);
        setNotice("Codespace status updated.");
      } else {
        await refresh();
      }
      window.dispatchEvent(new Event("evechain-provider-connections-changed"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "GitHub Codespaces operation failed.");
    } finally {
      setBusy("");
    }
  }

  const busyAction = busy.split(":")[0];
  const operationTitle = busyAction === "refresh"
    ? "Refreshing GitHub Codespaces"
    : busyAction === "create"
      ? "Creating Codespace"
      : busyAction === "startSandbox"
        ? "Starting Codespace"
        : busyAction === "stopSandbox"
          ? "Stopping Codespace"
          : busyAction === "deleteSandbox"
            ? "Deleting Codespace"
            : "Updating GitHub compute";

  return (
    <>
      <OperationOverlay
        status={busy ? "running" : error ? "error" : notice ? "success" : null}
        title={busy ? operationTitle : error ? "GitHub Codespaces needs attention" : "GitHub Codespaces updated"}
        message={busy ? "I'm carrying out this operation through your connected GitHub account." : error || notice}
        onDismiss={() => { setError(""); setNotice(""); }}
      />
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="github-codespaces-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">GitHub compute</p>
            <h4 id="github-codespaces-title" className="mt-1 text-base font-semibold text-slate-950">Codespaces</h4>
            <p className="mt-1 text-xs leading-5 text-slate-500">Create and manage temporary cloud development environments linked to your repositories.</p>
          </div>
          <button type="button" onClick={() => void refresh()} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">
            <RefreshCw size={13} className={busy === "refresh" ? "animate-spin" : ""}/> Refresh
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <p className="flex items-center gap-2 text-xs font-semibold text-amber-950"><AlertTriangle size={14}/> Not a persistent VPS</p>
          <p className="mt-1 text-[11px] leading-5 text-amber-900">Evechain can build Core and run a real temporary node runtime inside this Codespace. GitHub enforces a maximum 12-hour active lifetime and stops idle workspaces; the node resumes when the Codespace starts again. Public port forwarding does not by itself prove that external P2P peers can reach the node.</p>
          <a href="https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle" target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-950 underline underline-offset-2">GitHub lifecycle documentation <ExternalLink size={11}/></a>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 text-xs font-semibold text-slate-700">
            GitHub repository
            <input value={repository} onChange={event => setRepository(event.target.value)} placeholder="owner/repository" className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-medium outline-none focus:border-slate-400"/>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-slate-700">
            Branch or ref
            <input value={ref} onChange={event => setRef(event.target.value)} placeholder="main" className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-medium outline-none focus:border-slate-400"/>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-slate-700 sm:max-w-56">
            Idle timeout
            <select value={idleTimeout} onChange={event => setIdleTimeout(event.target.value)} className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none focus:border-slate-400">
              <option value="30">30 minutes</option>
              <option value="60">1 hour</option>
              <option value="120">2 hours</option>
              <option value="240">4 hours</option>
            </select>
          </label>
        </div>
        {automaticBootstrapAvailable ? (
          <div className="mt-3 rounded-xl border border-slate-200 p-3 text-[11px] leading-5 text-slate-700">
            <p className="font-semibold text-slate-900">Evechain node setup is enabled automatically.</p>
            <p className="mt-1">The Dev Container installs build tools, compiles Core, starts the Node Agent and restores the controller whenever this Codespace resumes. Shared Beta node creation runs only when canonical Beta trust settings are configured and verified.</p>
          </div>
        ) : (
          <p className="mt-3 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-600">Automatic setup is available for <strong>Evechain/node</strong> on <strong>main</strong>. You can still use the bootstrap command after creating a Codespace from another repository or branch.</p>
        )}
        <label className="mt-3 flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-700">
          <input type="checkbox" checked={acknowledge} onChange={event => setAcknowledge(event.target.checked)} className="mt-1 size-4 shrink-0 accent-slate-800"/>
          <span>I understand GitHub may bill my account, the Codespace can stop after inactivity, and GitHub enforces a 12-hour maximum lifetime. I will not rely on it for persistent node uptime.</span>
        </label>
        <button type="button" onClick={() => void act("createSandbox")} disabled={Boolean(busy) || !acknowledge || !repository.trim() || !ref.trim()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">
          {busy === "create" ? <LoaderCircle size={13} className="animate-spin"/> : <Plus size={13}/>}
          Create Codespace & prepare node runtime
        </button>

        {catalogWarning ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5" role="status">
            <p className="text-xs font-semibold text-slate-900">GitHub is connected; Codespaces inventory is temporarily unavailable</p>
            <p className="mt-1 break-words text-[11px] leading-5 text-slate-700">{catalogWarning}</p>
            <p className="mt-1 text-[11px] leading-5 text-slate-600">Your authorization has been saved. Use Refresh to retry the inventory request; you do not need to reconnect GitHub.</p>
          </div>
        ) : null}

        <div className="mt-6 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-3">
            <h5 className="text-sm font-semibold text-slate-900">Your Codespaces</h5>
            <span className="text-[10px] text-slate-400">{codespaces.length} found</span>
          </div>
          {codespaces.length ? (
            <div className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
              {codespaces.map(item => (
                <article key={item.id} className="py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-all text-xs font-semibold text-slate-900">{item.displayName || item.name}</p>
                      <p className="mt-1 break-all text-[10px] text-slate-500">{item.repository || "Repository unavailable"}{item.branch ? " · " + item.branch : ""}</p>
                      <p className="mt-1 text-[10px] text-slate-500">{stateLabel(item.status)}{item.machineDisplayName ? " · " + item.machineDisplayName : ""}</p>
                      {(item.repository || "").toLowerCase() === "evechain/node" && item.branch === "main" ? (
                        <p className="mt-1 text-[10px] font-medium text-slate-600" role="status">
                          {item.agentStatus === "online" ? "Evechain Agent online · open Console for node health" : item.agentStatus === "unreachable" ? "Agent not reachable yet · open the Codespace and expose port 8787" : "Checking Evechain Agent…"}
                        </p>
                      ) : null}
                    </div>
                    {item.webUrl ? <a href={item.webUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700">Open in GitHub <ExternalLink size={11}/></a> : null}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={Boolean(busy) || /available|running/i.test(item.status)} onClick={() => void act("startSandbox", item)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-40"><Play size={11}/> Start</button>
                    <button type="button" disabled={Boolean(busy) || !/available|running/i.test(item.status)} onClick={() => void act("stopSandbox", item)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-40"><Square size={11}/> Stop</button>
                    <button type="button" disabled={Boolean(busy)} onClick={() => void act("deleteSandbox", item)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-600 disabled:opacity-40"><Trash2 size={11}/> Delete</button>
                  </div>
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-slate-900">Evechain node runtime</p>
                      <span className="text-[10px] text-slate-500">Agent · port 8787</span>
                    </div>
                    <p className="mt-1 break-all font-mono text-[10px] text-slate-600">{agentAddress(item)}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <a href={"/console?agent=" + encodeURIComponent(agentAddress(item))} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-slate-950 px-2.5 text-[10px] font-semibold text-white">Open Evechain Console <ExternalLink size={11}/></a>
                      <button type="button" onClick={() => void copyCommand(installCommand(item), "Install command")} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700"><Copy size={11}/> Copy install command</button>
                      <button type="button" onClick={() => void copyCommand(publicNetworkCommand(item), "Port exposure command")} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700"><Copy size={11}/> Copy public-network command</button>
                      <button type="button" onClick={() => void copyCommand("cat ~/.config/evechain-node/setup-token", "Setup-token command")} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700"><Copy size={11}/> Copy setup-token command</button>
                    </div>
                    <p className="mt-2 text-[10px] leading-5 text-slate-500">For an older Evechain/node Codespace, run the install command first to pull the bootstrap, then use the Codespaces command palette to rebuild the container once so future starts run the recovery hook. For other repositories, the one-time installer prepares the runtime but does not install a resume hook into that repository. Run the public-network command only when you intend to expose the Agent, RPC and P2P ports; GitHub may enforce visibility policies. The setup token is shown only inside the Codespace terminal. The Console link works after port 8787 is public.</p>
                    {copyMessage ? <p className="mt-1 text-[10px] text-slate-600" role="status">{copyMessage}</p> : null}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-lg bg-slate-50 px-3 py-5 text-center text-xs text-slate-500">No Codespaces found for this GitHub account.</p>
          )}
        </div>
        <div className="mt-4 flex items-start gap-2 text-[10px] leading-5 text-slate-500"><CheckCircle2 size={13} className="mt-0.5 shrink-0"/> The Codespace belongs to your GitHub account. GitHub controls its machine availability, network access, billing and lifetime.</div>
      </section>
    </>
  );
}
