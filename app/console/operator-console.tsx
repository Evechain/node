"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity, AlertTriangle, CheckCircle2, Copy, Database, Download,
  FileCheck2, LoaderCircle, LockKeyhole, LogOut, Network, Pause, Play,
  RefreshCw, RotateCw, Terminal, Wifi
} from "lucide-react";
import EveIntelligenceInsight from "../components/eve-intelligence-insight";

type Deployment = {
  id: string;
  provider: string;
  status: string;
  nodeAgentUrl?: string | null;
  deploymentType?: "codespaces";
  codespaceName?: string;
};
type AgentStatus = {
  authenticated?: boolean;
  adminConfigured?: boolean;
  setupEnabled?: boolean;
  recoveryEnabled?: boolean;
};
type AgentBootstrap = {
  core?: { ready?: boolean; reason?: string; protocolVersion?: string; revision?: string };
  network?: {
    ready?: boolean; reason?: string; networkId?: string; profile?: string;
    protocolVersion?: string; genesisCommitment?: string; activeSigners?: number;
    quorumThresholdBps?: number; bootstrapPeerCount?: number;
  };
  nodeProvisioned?: boolean;
};
type AgentNode = {
  provisioned?: boolean; running?: boolean; desiredRunning?: boolean; nodeName?: string;
  nodeId?: string; peerId?: string; profile?: string; networkId?: string; protocolVersion?: string;
  genesisCommitment?: string; activeSigners?: number; signer?: boolean; manifestApproved?: boolean;
  lastError?: string | null; health?: {
    healthy?: boolean; height?: number; connected_peers?: number; storage_ok?: boolean;
    wal_consistency_ok?: boolean; [key: string]: unknown;
  } | null;
};
type AgentMetadata = { node_id?: string; peer_id?: string; operator_id?: string };
type AgentMode = "idle" | "checking" | "login" | "setup" | "recover" | "ready" | "error";
type NodeTab = "connection" | "runtime" | "identity" | "logs";

function agentAddress(item: Deployment) {
  return item.nodeAgentUrl || (item.deploymentType === "codespaces" && item.codespaceName
    ? "https://" + item.codespaceName + "-8787.app.github.dev" : "");
}
function normalizeAgentAddress(value: string) {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error("Enter the full Node Agent address, including https://."); }
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) throw new Error("Node Agent connections require HTTPS. HTTP is allowed only for localhost development.");
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) throw new Error("Enter only the Node Agent origin, without a path or credentials.");
  return url.origin;
}
async function agentFetch<T>(url: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set("accept", "application/json");
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (token) headers.set("authorization", "Bearer " + token);
  const response = await fetch(url, {
    ...init, headers, cache: "no-store",
    credentials: new URL(url).origin === window.location.origin ? "same-origin" : "omit"
  });
  if (!(response.headers.get("content-type") || "").includes("application/json")) throw new Error("This host did not return the Evechain Node Agent API. Check the Agent address.");
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error || "The Node Agent could not complete the request.") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return data as T;
}

export default function OperatorConsole() {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryRefreshing, setInventoryRefreshing] = useState(false);
  const [inventoryError, setInventoryError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [nodeTab, setNodeTab] = useState<NodeTab>("connection");
  const [selectedDeploymentId, setSelectedDeploymentId] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [agentMode, setAgentMode] = useState<AgentMode>("idle");
  const [agentError, setAgentError] = useState("");
  const [agentNotice, setAgentNotice] = useState("");
  const [clipboardNotice, setClipboardNotice] = useState("");
  const [recoveryEnabled, setRecoveryEnabled] = useState(false);
  const [agentToken, setAgentToken] = useState("");
  const [password, setPassword] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [bootstrap, setBootstrap] = useState<AgentBootstrap | null>(null);
  const [node, setNode] = useState<AgentNode | null>(null);
  const [metadata, setMetadata] = useState<AgentMetadata | null>(null);
  const [logs, setLogs] = useState("");
  const [agentBusy, setAgentBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"stop" | "restart" | null>(null);
  const [manifest, setManifest] = useState<File | null>(null);
  const [manifestBusy, setManifestBusy] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async (manual = false) => {
    if (busy.current) return;
    busy.current = true;
    if (manual) { setInventoryRefreshing(true); setInventoryError(""); }
    try {
      const response = await fetch("/api/deployments?limit=50", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || "Could not load your deployments.");
      setDeployments(Array.isArray(data.deployments) ? data.deployments : []);
    } catch (cause) {
      setInventoryError(cause instanceof Error ? cause.message : "Could not load deployments.");
    } finally {
      busy.current = false;
      setInventoryLoading(false);
      setInventoryRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const changed = () => void load(true);
    window.addEventListener("evechain-provider-connections-changed", changed);
    return () => window.removeEventListener("evechain-provider-connections-changed", changed);
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, load]);

  const networkReady = bootstrap?.network?.ready === true;

  function downloadLogs() {
    if (!logs) return;
    const blob = new Blob([logs], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "evechain-node-agent-logs-" + new Date().toISOString().replace(/[:.]/g, "-") + ".txt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyIdentity(value: string, name: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setAgentError("");
      setClipboardNotice(name + " copied.");
    } catch {
      setClipboardNotice("Clipboard unavailable in this browser.");
    }
  }

  async function refreshAgent(base = endpoint, token = agentToken) {
    setAgentBusy(true); setAgentError("");
    try {
      const root = base.replace(/\/$/, "");
      const [b, n, l] = await Promise.all([
        agentFetch<AgentBootstrap>(root + "/api/bootstrap", {}, token || undefined),
        agentFetch<AgentNode>(root + "/api/node", {}, token || undefined),
        agentFetch<{ logs?: string }>(root + "/api/logs", {}, token || undefined)
      ]);
      setBootstrap(b); setNode(n); setLogs(String(l.logs || ""));
      setMetadata(n.provisioned ? await agentFetch<AgentMetadata>(root + "/api/provider-metadata", {}, token || undefined) : null);
      setAgentMode("ready");
    } catch (cause) {
      if ((cause as Error & { status?: number }).status === 401) { setAgentToken(""); setAgentMode("login"); }
      setAgentError(cause instanceof Error ? cause.message : "Could not read Node Agent status.");
    } finally { setAgentBusy(false); }
  }
  async function connect(value = endpoint) {
    setAgentError(""); setAgentNotice(""); setAgentToken(""); setBootstrap(null); setNode(null); setMetadata(null); setLogs("");
    setAgentMode("checking");
    try {
      const root = normalizeAgentAddress(value);
      setEndpoint(root);
      const health = await agentFetch<{ service?: string; apiVersion?: number; capabilities?: string[] }>(root + "/api/healthz");
      if (health.service !== "evechain-node-agent" || health.apiVersion !== 1 || !health.capabilities?.includes("remote-portal")) {
        throw new Error("This address is not a compatible Evechain Node Agent endpoint.");
      }
      const session = await agentFetch<AgentStatus>(root + "/api/session");
      setRecoveryEnabled(session.recoveryEnabled === true);
      if (session.authenticated) { await refreshAgent(root, ""); setNodeTab("runtime"); }
      else setAgentMode(session.adminConfigured ? "login" : session.setupEnabled ? "setup" : "error");
      if (!session.adminConfigured && !session.setupEnabled) setAgentError("The host has not enabled first-time administrator setup. Its operator must issue a one-time setup token.");
    } catch (cause) {
      setAgentMode("error");
      setAgentError(cause instanceof Error ? cause.message : "The Node Agent could not be reached. Check the address and allowed portal origin.");
    }
  }
  async function auth(path: "/api/session" | "/api/setup" | "/api/recover", payload: Record<string, string>) {
    if (!endpoint || agentBusy) return;
    setAgentBusy(true); setAgentError("");
    try {
      const result = await agentFetch<{ sessionToken?: string }>(endpoint.replace(/\/$/, "") + path, { method: "POST", body: JSON.stringify(payload) });
      const token = String(result.sessionToken || "");
      if (!token) throw new Error("The Agent did not return a session token.");
      setAgentToken(token); setPassword(""); setSetupCode(""); setRecoveryCode(""); setNewPassword(""); setConfirmPassword("");
      await refreshAgent(endpoint, token);
      setNodeTab("runtime");
      setAgentNotice("Node Agent connected.");
    } catch (cause) {
      setAgentError(cause instanceof Error ? cause.message : "Node Agent authentication failed.");
    } finally { setAgentBusy(false); }
  }
  async function runAction(action: "start" | "stop" | "restart") {
    if (!endpoint || !agentToken || agentBusy) return;
    setAgentBusy(true); setAgentError(""); setAgentNotice("");
    try {
      await agentFetch(endpoint.replace(/\/$/, "") + "/api/node/action", { method: "POST", body: JSON.stringify({ action }) }, agentToken);
      setConfirmAction(null); await refreshAgent(endpoint, agentToken);
      setAgentNotice("The Agent accepted the " + action + " request.");
    } catch (cause) { setAgentError(cause instanceof Error ? cause.message : "The node operation failed."); }
    finally { setAgentBusy(false); }
  }
  async function disconnect() {
    try { if (endpoint) await agentFetch(endpoint.replace(/\/$/, "") + "/api/session", { method: "DELETE", body: "{}" }, agentToken || undefined); } catch {}
    setAgentToken(""); setAgentMode("idle"); setBootstrap(null); setNode(null); setMetadata(null); setLogs("");
    setAgentError(""); setAgentNotice(""); setPassword(""); setSetupCode(""); setRecoveryCode(""); setNewPassword(""); setConfirmPassword("");
    setNodeTab("connection");
  }
  async function installManifest() {
    if (!manifest || !agentToken || !endpoint || agentBusy || manifestBusy) return;
    setManifestBusy(true); setAgentError("");
    try {
      const manifestJson = await manifest.text();
      const result = await agentFetch<{ providerApproved?: boolean }>(endpoint.replace(/\/$/, "") + "/api/node/manifest", { method: "POST", body: JSON.stringify({ manifestJson }) }, agentToken);
      setManifest(null);
      setAgentNotice(result?.providerApproved === true
        ? "The quorum-signed network manifest is installed and this exact RPC identity is approved."
        : "The quorum-signed network manifest is installed. This Full Node is not listed as an approved RPC provider.");
      await refreshAgent(endpoint, agentToken);
    } catch (cause) { setAgentError(cause instanceof Error ? cause.message : "Manifest verification failed."); }
    finally { setManifestBusy(false); }
  }


  return <main id="main-content" className="mx-auto w-full max-w-[1120px] px-4 pb-12 pt-6 sm:px-6 lg:px-8">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Operator console</h1>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setAutoRefresh(value => !value)} aria-label={autoRefresh ? "Pause deployment updates" : "Resume deployment updates"} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700">
          {autoRefresh ? <Pause size={13}/> : <Play size={13}/>} Auto refresh {autoRefresh ? "On" : "Off"}
        </button>
        <button type="button" onClick={() => void load(true)} disabled={inventoryRefreshing || inventoryLoading} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 disabled:opacity-50">
          <RefreshCw size={13} className={inventoryRefreshing ? "animate-spin" : ""}/> Refresh
        </button>
        {agentMode === "ready" ? <button type="button" onClick={() => void disconnect()} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700"><LogOut size={13}/> Disconnect</button> : null}
      </div>
    </header>

    {inventoryError ? <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">{inventoryError}</p> : null}

    <nav aria-label="Node operations" className="mt-5 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">
      <div className="flex min-w-max gap-1 sm:min-w-0">
        {([
          ["connection", "Connection", Wifi],
          ["runtime", "Runtime", Activity],
          ["identity", "Identity & trust", Network],
          ["logs", "Logs", Terminal]
        ] as const).map(([key, title, Icon]) => (
          <button key={key} type="button" aria-pressed={nodeTab === key} onClick={() => setNodeTab(key)} className={"inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-[11px] font-semibold transition " + (nodeTab === key ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-100")}>
            <Icon size={14}/>{title}
          </button>
        ))}
      </div>
    </nav>

    {nodeTab === "connection" ? <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><LockKeyhole size={16}/> Connect to a node</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <label className="block text-[10px] font-semibold text-slate-600">Deployment
          <select value={selectedDeploymentId} onChange={event => {
            const value = event.target.value;
            setSelectedDeploymentId(value);
            const item = deployments.find(deployment => deployment.id === value);
            if (item) {
              const address = agentAddress(item);
              setEndpoint(address);
              setAgentToken("");
              setAgentMode("idle");
              setAgentError("");
              setBootstrap(null); setNode(null); setMetadata(null); setLogs("");
            }
          }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-normal text-slate-800">
            <option value="">{inventoryLoading ? "Loading deployments…" : "Select a deployment (optional)"}</option>
            {deployments.map(item => <option key={item.id} value={item.id} disabled={!agentAddress(item)}>{item.provider} · {item.id.slice(0, 12)} · {item.status}</option>)}
          </select>
        </label>
        <div>
          <label htmlFor="agent-url" className="block text-[10px] font-semibold text-slate-600">Node Agent URL</label>
          <div className="mt-1 flex gap-2">
            <input id="agent-url" type="url" value={endpoint} onChange={event => {
              setAgentToken(""); setAgentMode("idle"); setAgentError("");
              setNode(null); setBootstrap(null); setMetadata(null); setLogs("");
              setEndpoint(event.target.value); setSelectedDeploymentId("");
            }} placeholder="https://node-agent.example" className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-xs outline-none focus:border-slate-500"/>
            <button type="button" onClick={() => void connect()} disabled={!endpoint.trim() || agentMode === "checking"} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">
              {agentMode === "checking" ? <LoaderCircle size={13} className="animate-spin"/> : <Wifi size={13}/>} Connect
            </button>
          </div>
          <p className="mt-1.5 text-[10px] text-slate-500">Use HTTPS. The Agent must allow this portal origin.</p>
        </div>
      </div>

      {agentMode === "checking" ? <p className="mt-3 text-[10px] text-slate-500">Checking Node Agent…</p> : null}
      {agentMode === "login" || agentMode === "setup" || agentMode === "recover" ? <div className="mt-4 max-w-lg rounded-xl border border-slate-200 bg-slate-50 p-4">
        {agentMode === "login" ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); void auth("/api/session", { password }); }}>
          <h3 className="text-xs font-semibold text-slate-900">Administrator sign-in</h3>
          <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required placeholder="Node administrator password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/>
          <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={!password || agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">{agentBusy ? "Signing in…" : "Sign in"}</button>{recoveryEnabled ? <button type="button" onClick={() => { setAgentMode("recover"); setAgentError(""); }} className="text-[10px] font-semibold text-blue-700">Use recovery code</button> : null}</div>
        </form> : agentMode === "setup" ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (newPassword !== confirmPassword) { setAgentError("Passwords do not match."); return; } void auth("/api/setup", { token: setupCode, password: newPassword }); }}>
          <h3 className="text-xs font-semibold text-slate-900">First administrator setup</h3>
          <p className="text-[10px] text-slate-500">One-time setup token · password must be at least 20 characters.</p>
          <input type="password" value={setupCode} onChange={event => setSetupCode(event.target.value)} required placeholder="One-time setup token" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/>
          <input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={20} required placeholder="New administrator password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/>
          <input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={20} required placeholder="Confirm password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/>
          <button type="submit" disabled={!setupCode || newPassword.length < 20 || agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">Create administrator</button>
        </form> : <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (newPassword !== confirmPassword) { setAgentError("Passwords do not match."); return; } void auth("/api/recover", { token: recoveryCode, password: newPassword }); }}>
          <h3 className="text-xs font-semibold text-slate-900">Recover administrator access</h3>
          <p className="text-[10px] text-slate-500">Recovery token · new password must be at least 20 characters.</p>
          <input type="password" value={recoveryCode} onChange={event => setRecoveryCode(event.target.value)} required placeholder="Recovery token" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/>
          <input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={20} required placeholder="New administrator password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/>
          <input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={20} required placeholder="Confirm password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/>
          <div className="flex items-center gap-3"><button type="submit" disabled={!recoveryCode || newPassword.length < 20 || agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">Reset password</button><button type="button" onClick={() => setAgentMode("login")} className="text-[10px] font-semibold text-blue-700">Back to sign in</button></div>
        </form>}
      </div> : agentMode === "ready" ? <p className="mt-4 inline-flex items-center gap-2 text-[11px] font-medium text-emerald-700"><CheckCircle2 size={14}/> Connected to {endpoint}</p> : null}
    </section> : null}

    {nodeTab === "runtime" ? <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      {agentMode === "ready" && node ? <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-base font-semibold text-slate-950">{node.nodeName || "Evechain node"}</h2><p className="mt-1 text-[10px] text-slate-500">{endpoint}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={"rounded-full px-2.5 py-1 text-[10px] font-semibold " + (node.running ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600")}>{node.running ? "Running" : node.provisioned ? "Stopped" : "Not provisioned"}</span>
            {node.provisioned ? !node.running ? <button type="button" onClick={() => void runAction("start")} disabled={agentBusy} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-[10px] font-semibold text-white"><Play size={12}/> Start</button> : <><button type="button" onClick={() => setConfirmAction("restart")} disabled={agentBusy} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold"><RotateCw size={12}/> Restart</button><button type="button" onClick={() => setConfirmAction("stop")} disabled={agentBusy} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-[10px] font-semibold text-rose-700"><Pause size={12}/> Stop</button></> : null}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Ledger height</p><p className="mt-1 text-lg font-semibold text-slate-900">{typeof node.health?.height === "number" ? node.health.height.toLocaleString() : "—"}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Peers</p><p className="mt-1 text-lg font-semibold text-slate-900">{typeof node.health?.connected_peers === "number" ? node.health.connected_peers : "—"}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Health</p><p className="mt-1 text-sm font-semibold text-slate-900">{node.health?.healthy === true ? "Healthy" : node.running ? "Degraded" : "Stopped"}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Role</p><p className="mt-1 text-sm font-semibold text-slate-900">{node.signer === false ? "Non-signing" : node.signer === true ? "Signer" : "—"}</p></div>
        </div>
        {node.lastError ? <p className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-5 text-amber-900"><AlertTriangle size={13} className="mt-0.5 shrink-0"/>{node.lastError}</p> : null}
        {agentBusy ? <p className="mt-3 text-[10px] text-slate-500">Updating node status…</p> : null}
      </> : <div className="py-10 text-center"><Activity size={20} className="mx-auto text-slate-300"/><p className="mt-2 text-xs font-semibold text-slate-800">Connect a Node Agent first</p><button type="button" onClick={() => setNodeTab("connection")} className="mt-3 text-[10px] font-semibold text-blue-700">Go to connection</button></div>}
    </section> : null}

    {nodeTab === "identity" ? <section className="mt-4 space-y-3">
      {agentMode === "ready" && node ? <>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-800"><Database size={14}/> Core & Beta trust</h2>
            <dl className="mt-3 space-y-2 text-[10px]">
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Core build</dt><dd className={bootstrap?.core?.ready ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>{bootstrap?.core?.ready ? "Verified" : "Not ready"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Beta network</dt><dd className={networkReady ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>{networkReady ? "Verified" : "Pending"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Profile</dt><dd>{bootstrap?.network?.profile || node.profile || "—"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Protocol</dt><dd>{bootstrap?.network?.protocolVersion || node.protocolVersion || "—"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Active signers</dt><dd>{bootstrap?.network?.activeSigners ?? node.activeSigners ?? "—"}</dd></div>
            </dl>
            <div className="mt-3 break-all border-t border-slate-100 pt-3 text-[9px] text-slate-500">Genesis {bootstrap?.network?.genesisCommitment || node.genesisCommitment || "Not verified"}</div>
            {bootstrap?.network?.reason || bootstrap?.core?.reason ? <p className="mt-3 rounded-lg bg-amber-50 p-2 text-[10px] leading-5 text-amber-900">{bootstrap?.network?.reason || bootstrap?.core?.reason}</p> : null}
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-800"><Network size={14}/> Node identity</h2>
            {node.provisioned ? <div className="mt-3 space-y-3 text-[10px]">
              <div><div className="flex items-center justify-between gap-2"><p className="text-slate-500">Node ID</p>{(node.nodeId || metadata?.node_id) ? <button type="button" onClick={() => void copyIdentity(node.nodeId || metadata?.node_id || "", "Node ID")} className="inline-flex items-center gap-1 text-[9px] font-semibold text-blue-700"><Copy size={10}/> Copy</button> : null}</div><p className="break-all font-mono text-[9px]">{node.nodeId || metadata?.node_id || "—"}</p></div>
              <div><div className="flex items-center justify-between gap-2"><p className="text-slate-500">Peer ID</p>{(node.peerId || metadata?.peer_id) ? <button type="button" onClick={() => void copyIdentity(node.peerId || metadata?.peer_id || "", "Peer ID")} className="inline-flex items-center gap-1 text-[9px] font-semibold text-blue-700"><Copy size={10}/> Copy</button> : null}</div><p className="break-all font-mono text-[9px]">{node.peerId || metadata?.peer_id || "—"}</p></div>
              <div className="flex justify-between gap-2 border-t border-slate-100 pt-2"><span className="text-slate-500">Manifest approved</span><b>{node.manifestApproved ? "Yes" : "No"}</b></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500">Storage / WAL</span><b className={node.health?.storage_ok === true && node.health?.wal_consistency_ok === true ? "text-emerald-700" : "text-amber-700"}>{node.health ? (node.health.storage_ok === true && node.health.wal_consistency_ok === true ? "Healthy" : "Check required") : "Unavailable"}</b></div>
            </div> : <p className="mt-3 text-[10px] text-slate-500">No node identity is provisioned.</p>}
          </div>
        </div>
        {node.provisioned ? <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800"><FileCheck2 size={14}/> Signed network manifest</div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input type="file" accept=".json,application/json" onChange={event => setManifest(event.target.files?.[0] || null)} className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-200 p-2 text-[10px]"/>
            <button type="button" onClick={() => void installManifest()} disabled={!manifest || manifestBusy || agentBusy} className="min-h-10 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold disabled:opacity-50">{manifestBusy ? "Verifying…" : "Verify & install"}</button>
          </div>
        </div> : null}
      </> : <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center"><Network size={20} className="mx-auto text-slate-300"/><p className="mt-2 text-xs font-semibold text-slate-800">Connect a Node Agent first</p><button type="button" onClick={() => setNodeTab("connection")} className="mt-3 text-[10px] font-semibold text-blue-700">Go to connection</button></div>}
    </section> : null}

    {nodeTab === "logs" ? <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-800"><Terminal size={14}/> Node logs</h2>
        <div className="flex items-center gap-3">
          <button type="button" onClick={downloadLogs} disabled={!logs} className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 disabled:opacity-40"><Download size={11}/> Download</button>
          <button type="button" onClick={() => void refreshAgent()} disabled={agentMode !== "ready" || agentBusy} className="text-[10px] font-semibold text-blue-700 disabled:opacity-40">Reload</button>
        </div>
      </div>
      {agentMode === "ready" ? <pre className="mt-3 max-h-[65vh] min-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 font-mono text-[9px] leading-5 text-slate-200">{logs ? logs.slice(-16000) : "No runtime logs returned by the Agent."}</pre> : <div className="py-10 text-center"><p className="text-xs font-semibold text-slate-800">Connect a Node Agent first</p><button type="button" onClick={() => setNodeTab("connection")} className="mt-3 text-[10px] font-semibold text-blue-700">Go to connection</button></div>}
    </section> : null}

    {agentError ? <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] leading-5 text-rose-800">{agentError}</p> : null}
    {agentNotice ? <p role="status" className="mt-3 text-[10px] text-emerald-700">{agentNotice}</p> : null}
    {clipboardNotice ? <p role="status" className="mt-2 text-[10px] text-slate-500">{clipboardNotice}</p> : null}
    {agentError || agentNotice ? <div className="mt-3"><EveIntelligenceInsight kind={agentError ? "error" : "success"} title={agentError ? "Node operation needs attention" : "Node operation confirmed"} message={agentError || agentNotice} page="/console" context={{ source: "operator_console", nodeId: node?.nodeId || null, networkId: node?.networkId || null, profile: node?.profile || null, provisioned: node?.provisioned === true, running: node?.running === true }} compact/></div> : null}

    {confirmAction ? <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4"><section role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><h2 className="text-sm font-semibold text-slate-950">{confirmAction === "stop" ? "Stop this node?" : "Restart this node?"}</h2><p className="mt-2 text-[11px] leading-5 text-slate-600">{confirmAction === "stop" ? "The node process will stop. The cloud server and its data will remain." : "The node will stop and start again, interrupting network connectivity briefly."}</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setConfirmAction(null)} className="min-h-9 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold">Cancel</button><button type="button" onClick={() => void runAction(confirmAction)} disabled={agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white">Confirm {confirmAction}</button></div></section></div> : null}
  </main>;
}
