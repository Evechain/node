"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, CircleAlert, LayoutDashboard,
  Cloud, Copy, Database, Download, ExternalLink, FileCheck2, HardDrive, LoaderCircle,
  LockKeyhole, LogOut, Network, Pause, Play, RefreshCw, RotateCw, Search,
  Server, ShieldCheck, Terminal, Wifi, Zap
} from "lucide-react";
import ProviderLogo from "../components/provider-logo";
import EveIntelligenceInsight from "../components/eve-intelligence-insight";

type EventRecord = { type: string; message: string; createdAt: string };
type Deployment = {
  id: string; provider: string; status: string; progress: number; region?: string | null;
  plan?: string | null; providerResourceId?: string | null; publicIpv4?: string | null;
  publicIpv6?: string | null; nodeAgentUrl?: string | null; errorCode?: string | null;
  errorMessage?: string | null; createdAt: string; updatedAt: string; events?: EventRecord[];
  deploymentType?: "codespaces"; codespaceName?: string; stage?: string; message?: string;
};
type Provider = {
  id: string; name: string; accountLabel?: string | null; serverProvisioning?: boolean;
  canRunNode?: boolean; isNotebookRuntime?: boolean; isSandboxRuntime?: boolean;
};
type Readiness = {
  checkedAt?: string; databaseReady?: boolean; provisioningEnabled?: boolean;
  betaBootstrapReady?: boolean; nodeActivationEnabled?: boolean; code?: string; reason?: string;
};
type AgentStatus = {
  authenticated?: boolean; adminConfigured?: boolean; setupEnabled?: boolean; recoveryEnabled?: boolean;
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
type Filter = "all" | "active" | "ready" | "attention" | "deleted";
type SortMode = "newest" | "oldest" | "progress";
type RuntimeFilter = "all" | "cloud" | "temporary";
type ConsoleTab = "overview" | "deployments" | "nodes" | "activity";

const when = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
};
const ago = (value?: string | null) => {
  if (!value) return "No recent activity";
  const secs = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  if (!Number.isFinite(secs)) return "Recently";
  const unit = Math.abs(secs) < 60 ? "second" : Math.abs(secs) < 3600 ? "minute" : Math.abs(secs) < 86400 ? "hour" : "day";
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(secs / (unit === "second" ? 1 : unit === "minute" ? 60 : unit === "hour" ? 3600 : 86400)), unit as Intl.RelativeTimeFormatUnit);
};
const label = (status: string) => ({
  ready: "Ready", failed: "Failed", cleanup_required: "Cleanup needed", deleted: "Deleted",
  queued: "Queued", running: "Running", blocked: "Blocked", creating_server: "Creating server",
  bootstrapping_os: "Preparing host", installing_dependencies: "Installing dependencies",
  building_core: "Building Core", installing_node_agent: "Installing Node Agent",
  verifying_beta_network: "Verifying Beta", creating_node_identity: "Creating node identity",
  waiting_for_beta_trust: "Waiting for Beta trust", waiting_for_sync: "Waiting for sync"
}[status] || status.replaceAll("_", " "));
const active = (item: Deployment) => !["ready", "failed", "cleanup_required", "deleted", "blocked"].includes(item.status);
const attention = (item: Deployment) => ["failed", "cleanup_required", "blocked"].includes(item.status);
const tone = (status: string) => status === "ready" ? "border-emerald-200 bg-emerald-50 text-emerald-800" :
  ["failed", "cleanup_required", "blocked"].includes(status) ? "border-rose-200 bg-rose-50 text-rose-800" :
  status === "deleted" ? "border-slate-200 bg-slate-100 text-slate-500" : "border-blue-200 bg-blue-50 text-blue-800";
function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function exportDeployments(rows: Deployment[]) {
  const headers = [
    "Deployment ID", "Runtime type", "Provider", "Status", "Progress",
    "Region", "Plan", "Provider resource ID", "Public IPv4", "Public IPv6",
    "Node Agent URL", "Created at", "Updated at", "Error code", "Error message", "Event count"
  ];
  const lines = [
    headers.map(csvCell).join(","),
    ...rows.map(item => [
      item.id, item.deploymentType === "codespaces" ? "temporary" : "cloud",
      item.provider, item.status, item.progress, item.region, item.plan,
      item.providerResourceId, item.publicIpv4, item.publicIpv6, item.nodeAgentUrl,
      item.createdAt, item.updatedAt, item.errorCode, item.errorMessage, item.events?.length || 0
    ].map(csvCell).join(","))
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "evechain-operator-deployments-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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
    error.status = response.status; throw error;
  }
  return data as T;
}

function Metric({ title, value, note, icon: Icon, color = "slate" }: {
  title: string; value: string | number; note: string; icon: typeof Server; color?: "slate" | "green" | "blue" | "amber";
}) {
  const styles = { slate: "bg-slate-100 text-slate-600", green: "bg-emerald-50 text-emerald-700", blue: "bg-blue-50 text-blue-700", amber: "bg-amber-50 text-amber-700" };
  return <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
    <div className="flex items-start justify-between gap-3"><div>
      <p className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-500">{title}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{value}</p>
      <p className="mt-1 text-[10px] leading-4 text-slate-500">{note}</p>
    </div><span className={"grid size-9 shrink-0 place-items-center rounded-xl " + styles[color]}><Icon size={17}/></span></div>
  </article>;
}
function CheckRow({ title, ok, detail }: { title: string; ok: boolean; detail: string }) {
  return <div className="flex items-start gap-3 py-3">
    <span className={"mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg " + (ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{ok ? <CheckCircle2 size={14}/> : <CircleAlert size={14}/>}</span>
    <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-slate-800">{title}</p><p className="mt-0.5 text-[10px] leading-5 text-slate-500">{detail}</p></div>
    <span className={"pt-0.5 text-[9px] font-bold uppercase tracking-[.1em] " + (ok ? "text-emerald-700" : "text-amber-700")}>{ok ? "Ready" : "Pending"}</span>
  </div>;
}

export default function OperatorConsole() {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [runtimeFilter, setRuntimeFilter] = useState<RuntimeFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [activeTab, setActiveTab] = useState<ConsoleTab>("overview");
  const [expanded, setExpanded] = useState<string | null>(null);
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
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteChecked, setDeleteChecked] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async (manual = false) => {
    if (busy.current) return;
    busy.current = true;
    if (manual) { setRefreshing(true); setError(""); }
    try {
      const [historyResponse, statusResponse] = await Promise.all([
        fetch("/api/deployments?limit=50", { cache: "no-store" }),
        fetch("/api/deployment/capabilities", { cache: "no-store" })
      ]);
      const [history, status] = await Promise.all([
        historyResponse.json().catch(() => ({})), statusResponse.json().catch(() => ({}))
      ]);
      if (!historyResponse.ok) throw new Error(history?.error || "Your deployment inventory is unavailable.");
      setDeployments(Array.isArray(history.deployments) ? history.deployments : []);
      setProviders(Array.isArray(history.connectedProviders) ? history.connectedProviders : []);
      setReadiness(history.capabilities || (statusResponse.ok ? status : null));
      setError(!statusResponse.ok ? status?.reason || status?.error || "Readiness checks are unavailable." : "");
      setUpdatedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The operator console could not load account data.");
    } finally { busy.current = false; setLoading(false); setRefreshing(false); }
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

  const stats = useMemo(() => ({
    all: deployments.length,
    ready: deployments.filter(item => item.status === "ready").length,
    active: deployments.filter(active).length,
    attention: deployments.filter(attention).length
  }), [deployments]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deployments.filter(item => {
      const hit = !q || [item.id, item.provider, item.region, item.plan, item.publicIpv4, item.publicIpv6, item.codespaceName, item.stage, item.message]
        .some(v => String(v || "").toLowerCase().includes(q));
      const providerMatch = providerFilter === "all" || item.provider === providerFilter;
      const runtimeMatch = runtimeFilter === "all" ||
        (runtimeFilter === "temporary" && item.deploymentType === "codespaces") ||
        (runtimeFilter === "cloud" && item.deploymentType !== "codespaces");
      const statusMatch = filter === "all" || (filter === "active" && active(item)) ||
        (filter === "ready" && item.status === "ready") ||
        (filter === "attention" && attention(item)) ||
        (filter === "deleted" && item.status === "deleted");
      return hit && providerMatch && runtimeMatch && statusMatch;
    }).sort((left, right) => {
      if (sortMode === "progress") return right.progress - left.progress;
      const difference = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
      return sortMode === "oldest" ? difference : -difference;
    });
  }, [deployments, search, filter, providerFilter, runtimeFilter, sortMode]);

  const activity = useMemo(() => deployments.flatMap(item =>
    (item.events || []).map(event => ({
      ...event, deploymentId: item.id, provider: item.provider
    }))
  ).sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()).slice(0, 8), [deployments]);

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

  async function copyIdentity(value: string, label: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setAgentError("");
      setClipboardNotice(label + " copied to clipboard.");
    } catch {
      setClipboardNotice("Clipboard access is unavailable in this browser.");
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
      if (session.authenticated) { await refreshAgent(root, ""); }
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
      setAgentNotice("Node Agent administrator authentication succeeded. The host status snapshot was loaded.");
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
  }
  async function installManifest() {
    if (!manifest || !agentToken || !endpoint || agentBusy || manifestBusy) return;
    setManifestBusy(true); setAgentError("");
    try {
      const manifestJson = await manifest.text();
      await agentFetch(endpoint.replace(/\/$/, "") + "/api/node/manifest", { method: "POST", body: JSON.stringify({ manifestJson }) }, agentToken);
      setManifest(null); setAgentNotice("The signed manifest passed the Node Agent verification step.");
      await refreshAgent(endpoint, agentToken);
    } catch (cause) { setAgentError(cause instanceof Error ? cause.message : "Manifest verification failed."); }
    finally { setManifestBusy(false); }
  }
  async function deleteDeployment(id: string) {
    if (!deleteChecked || deleting) return;
    setDeleting(true); setError("");
    try {
      const response = await fetch("/api/deployments/" + encodeURIComponent(id), {
        method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmDelete: true })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result?.error || "The provider did not confirm deletion.");
      setDeleteId(null); setDeleteChecked(false); await load(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Cloud server deletion failed."); }
    finally { setDeleting(false); }
  }
  const selectedForDelete = deployments.find(item => item.id === deleteId) || null;
  const networkReady = bootstrap?.network?.ready === true;

  return <main id="main-content" className="mx-auto w-full max-w-[1440px] px-4 pb-12 pt-6 sm:px-6 lg:px-8">
    <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-slate-500"><Terminal size={13}/> Operations / Control plane</div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Operator console</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Your deployment fleet, provider infrastructure and authenticated node operations.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2"><span className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-semibold text-slate-600"><span className={"size-2 rounded-full " + (error ? "bg-amber-500" : "bg-emerald-500")}/>{error ? "Needs attention" : "Account connected"}</span>
        <button type="button" onClick={() => setAutoRefresh(value => !value)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"><span className={"size-2 rounded-full " + (autoRefresh ? "bg-emerald-500" : "bg-slate-300")}/>{autoRefresh ? "Pause updates" : "Resume updates"}</button>
        <button type="button" onClick={() => void load(true)} disabled={refreshing || loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-50"><RefreshCw size={14} className={refreshing ? "animate-spin" : ""}/> Refresh</button>
        <Link href="/deploy" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white"><Zap size={14}/> Deploy node</Link>
      </div>
    </header>
    {error ? <><div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900" role="status"><AlertTriangle size={15} className="mt-0.5 shrink-0"/><span className="flex-1">{error}</span><button type="button" onClick={() => void load(true)} className="font-semibold underline">Retry</button></div><div className="mt-3"><EveIntelligenceInsight kind="error" title="Operator control plane needs attention" message={error} page="/console" context={{ source: "operator_console", operation: "account_inventory" }} compact/></div></> : null}

    <nav aria-label="Operator console sections" className="mt-5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5">
      <div role="group" aria-label="Console sections" className="flex min-w-max gap-1 sm:min-w-0">
        <button type="button" aria-pressed={activeTab === "overview"} onClick={() => setActiveTab("overview")} className={"inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition " + (activeTab === "overview" ? "bg-slate-950 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}><LayoutDashboard size={15}/> Overview</button>
        <button type="button" aria-pressed={activeTab === "deployments"} onClick={() => setActiveTab("deployments")} className={"inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition " + (activeTab === "deployments" ? "bg-slate-950 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}><Server size={15}/> Deployments <span className={"rounded-full px-1.5 py-0.5 text-[9px] tabular-nums " + (activeTab === "deployments" ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500")}>{stats.all}</span></button>
        <button type="button" aria-pressed={activeTab === "nodes"} onClick={() => setActiveTab("nodes")} className={"inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition " + (activeTab === "nodes" ? "bg-slate-950 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}><LockKeyhole size={15}/> Node operations <span className={"rounded-full px-1.5 py-0.5 text-[9px] " + (activeTab === "nodes" ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500")}>{agentMode === "ready" ? "Connected" : "Agent"}</span></button>
        <button type="button" aria-pressed={activeTab === "activity"} onClick={() => setActiveTab("activity")} className={"inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition " + (activeTab === "activity" ? "bg-slate-950 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}><Activity size={15}/> Activity <span className={"rounded-full px-1.5 py-0.5 text-[9px] tabular-nums " + (activeTab === "activity" ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500")}>{activity.length}</span></button>
      </div>
    </nav>

    {activeTab === "overview" ? <div className="mt-5 space-y-5" role="region" aria-label="Operator overview">
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Metric title="Deployment records" value={loading ? "—" : stats.all} note="Cloud and Codespaces jobs" icon={Server}/>
      <Metric title="Ready nodes" value={loading ? "—" : stats.ready} note="Deployment controller marked ready" icon={CheckCircle2} color="green"/>
      <Metric title="In progress" value={loading ? "—" : stats.active} note="Provisioning or node setup" icon={Activity} color="blue"/>
      <Metric title="Needs attention" value={loading ? "—" : stats.attention} note="Failed, blocked or cleanup required" icon={AlertTriangle} color="amber"/>
    </section>

    <section className="mt-5 grid gap-4 xl:grid-cols-[1.3fr_.9fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500"><ShieldCheck size={14}/> Network launch readiness</div><h2 className="mt-2 text-base font-semibold text-slate-950">Control plane checks</h2><p className="mt-1 text-[11px] leading-5 text-slate-500">Reported by the current deployment service, separate from each node’s host-level health.</p></div><Link href="/status" className="inline-flex min-h-8 items-center gap-1 text-[10px] font-semibold text-blue-700">Network status <ArrowRight size={12}/></Link></div>
        <div className="mt-3 divide-y divide-slate-100">
          <CheckRow title="Deployment database" ok={readiness?.databaseReady === true} detail={readiness?.databaseReady ? "Account-owned deployment records are available." : "The deployment database is not reporting ready."}/>
          <CheckRow title="VM provisioning" ok={readiness?.provisioningEnabled === true} detail={readiness?.provisioningEnabled ? "A real VM create and lifecycle adapter is enabled." : "No supported VM provider is currently enabled."}/>
          <CheckRow title="Canonical Beta trust package" ok={readiness?.betaBootstrapReady === true} detail={readiness?.betaBootstrapReady ? "Pinned network identity, genesis commitment, Core and Agent revisions, and approved peers are configured." : "A VM may be created, but shared Beta activation still needs the canonical trust package."}/>
          <CheckRow title="Beta node activation" ok={readiness?.nodeActivationEnabled === true} detail={readiness?.nodeActivationEnabled ? "The Beta activation gate is open." : "Activation remains separate from VM creation and depends on verified Beta trust."}/>
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-3 text-[10px] text-slate-400"><span>{readiness?.code || "Waiting for readiness"}</span><span>Checked {when(readiness?.checkedAt)}</span></div>
        {readiness?.reason ? <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5 text-[10px] leading-5 text-slate-600">{readiness.reason}</p> : null}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3"><div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500"><Cloud size={14}/> Infrastructure</div><h2 className="mt-2 text-base font-semibold text-slate-950">Connected providers</h2><p className="mt-1 text-[11px] text-slate-500">{providers.length} linked account{providers.length === 1 ? "" : "s"}</p></div><Link href="/providers" className="text-[10px] font-semibold text-blue-700">Manage <ArrowRight size={12}/></Link></div>
        {providers.length ? <div className="mt-3 divide-y divide-slate-100">{providers.slice(0, 6).map(p => {
          const kind = p.isNotebookRuntime ? "Temporary notebook" : p.isSandboxRuntime ? "Temporary compute" : p.serverProvisioning ? "Cloud VM provider" : "Connected account";
          return <div key={p.id} className="flex items-center gap-3 py-3"><ProviderLogo id={p.id} name={p.name} size={25}/><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-slate-800">{p.name}</p><p className="truncate text-[10px] text-slate-500">{p.accountLabel || kind} · {kind}</p></div><span className={"rounded-full px-2 py-1 text-[9px] font-semibold " + (p.canRunNode ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>{p.canRunNode ? "VM deploy" : p.isNotebookRuntime || p.isSandboxRuntime ? "Temporary" : "Connected"}</span></div>;
        })}</div> : <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center"><Cloud size={20} className="mx-auto text-slate-300"/><p className="mt-2 text-xs font-semibold text-slate-700">No provider accounts connected</p><p className="mt-1 text-[10px] text-slate-500">Connect infrastructure to deploy a node.</p><Link href="/providers" className="mt-3 inline-flex min-h-9 items-center rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white">Connect provider</Link></div>}
        <p className="mt-3 border-t border-slate-100 pt-3 text-[10px] leading-5 text-slate-500"><HardDrive size={12} className="mr-1 inline"/>Codespaces and notebook/sandbox runtimes are temporary compute, not permanent VPS infrastructure.</p>
      </div>
    </section>
    <section className="grid gap-3 md:grid-cols-3">
      <Link href="/deployments" className="rounded-2xl border border-slate-200 bg-white p-4 hover:bg-slate-50"><Server size={16} className="text-slate-500"/><h3 className="mt-3 text-xs font-semibold">Deployment workbench</h3><p className="mt-1 text-[10px] leading-5 text-slate-500">Full event history, filters, provider checks and export.</p></Link>
      <Link href="/providers" className="rounded-2xl border border-slate-200 bg-white p-4 hover:bg-slate-50"><Cloud size={16} className="text-slate-500"/><h3 className="mt-3 text-xs font-semibold">Provider accounts</h3><p className="mt-1 text-[10px] leading-5 text-slate-500">Manage cloud, notebook and temporary runtime connections.</p></Link>
      <Link href="/status" className="rounded-2xl border border-slate-200 bg-white p-4 hover:bg-slate-50"><Activity size={16} className="text-slate-500"/><h3 className="mt-3 text-xs font-semibold">Network status</h3><p className="mt-1 text-[10px] leading-5 text-slate-500">Network-wide status stays separate from individual host health.</p></Link>
    </section>
    </div> : null}

    {activeTab === "deployments" ? <section className="mt-5 rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500"><Server size={14}/> Operator inventory</div><h2 className="mt-1.5 text-base font-semibold text-slate-950">Your node deployments</h2><p className="mt-1 text-[11px] text-slate-500">Cloud servers and temporary node jobs returned by your Evechain account.</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={!visible.length} title="Exports currently loaded deployment records after applying the active filters." onClick={() => exportDeployments(visible)} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[10px] font-semibold text-slate-700 disabled:opacity-40"><Download size={12}/> Export filtered CSV</button><Link href="/deployments" className="inline-flex min-h-9 items-center gap-2 self-start rounded-xl border border-slate-200 px-3 text-[10px] font-semibold text-slate-700">Full deployment workbench <ArrowRight size={12}/></Link></div></div>
      <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5"><div className="relative min-w-0"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search provider, ID, region, IP or deployment stage" className="min-h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-blue-500"/></div><div className="grid gap-2 sm:grid-cols-3"><label className="text-[9px] font-semibold uppercase tracking-[.1em] text-slate-500">Provider<select value={providerFilter} onChange={event => setProviderFilter(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-normal normal-case tracking-normal text-slate-700"><option value="all">All providers</option>{Array.from(new Set(deployments.map(item => item.provider))).sort().map(provider => <option key={provider} value={provider}>{provider}</option>)}</select></label><label className="text-[9px] font-semibold uppercase tracking-[.1em] text-slate-500">Runtime<select value={runtimeFilter} onChange={event => setRuntimeFilter(event.target.value as RuntimeFilter)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-normal normal-case tracking-normal text-slate-700"><option value="all">All runtimes</option><option value="cloud">Cloud VM</option><option value="temporary">Temporary compute</option></select></label><label className="text-[9px] font-semibold uppercase tracking-[.1em] text-slate-500">Sort by<select value={sortMode} onChange={event => setSortMode(event.target.value as SortMode)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-normal normal-case tracking-normal text-slate-700"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="progress">Progress</option></select></label></div><div className="flex flex-wrap items-center gap-1.5">{([["all","All"],["active","In progress"],["ready","Ready"],["attention","Attention"],["deleted","Deleted"]] as [Filter,string][]).map(([key,text]) => <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key} className={"min-h-9 rounded-lg px-3 text-[10px] font-semibold " + (filter === key ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-600")}>{text}</button>)}<span className="ml-auto text-[10px] tabular-nums text-slate-400">{visible.length} of {deployments.length} shown</span></div></div>
      {loading ? <div className="flex items-center justify-center gap-2 p-14 text-xs text-slate-500"><LoaderCircle size={15} className="animate-spin"/> Loading deployment inventory…</div> : visible.length ? <div className="divide-y divide-slate-100">
        {visible.map(item => {
          const isOpen = expanded === item.id;
          const addr = agentAddress(item);
          return <article id={"deployment-" + item.id} key={item.id} className="p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div className="flex min-w-0 items-start gap-3"><div className="shrink-0"><ProviderLogo id={item.provider} name={item.provider} size={22}/></div><div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-bold uppercase tracking-[.1em] text-slate-500">{item.provider}</span>{item.deploymentType === "codespaces" ? <span className="rounded-full bg-violet-50 px-2 py-1 text-[9px] font-semibold text-violet-700">Temporary runtime</span> : null}<span className={"rounded-full border px-2.5 py-1 text-[9px] font-bold " + tone(item.status)}>{label(item.status)}</span></div>
              <div className="mt-1 flex flex-wrap items-center gap-2"><h3 className="break-all text-xs font-semibold text-slate-950">{item.id}</h3><button type="button" onClick={() => void navigator.clipboard?.writeText(item.id)} className="text-[9px] font-semibold text-slate-500 hover:text-slate-900"><Copy size={10} className="inline"/> Copy ID</button></div>
              <p className="mt-1 text-[10px] text-slate-500">{item.region || "Region pending"} · {item.plan || item.codespaceName || "Machine not recorded"} · Updated {ago(item.updatedAt)}</p>
            </div></div><div className="flex flex-wrap items-center gap-2 lg:justify-end">
              {addr ? <button type="button" onClick={() => { setActiveTab("nodes"); setEndpoint(addr); window.setTimeout(() => document.getElementById("agent-access")?.scrollIntoView({ behavior: "smooth" }), 80); void connect(addr); }} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white"><Terminal size={12}/> Manage node</button> : <span className="inline-flex min-h-9 items-center rounded-lg bg-slate-100 px-3 text-[10px] text-slate-500">Agent endpoint pending</span>}
              <button type="button" onClick={() => setExpanded(isOpen ? null : item.id)} aria-expanded={isOpen} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold text-slate-700">{isOpen ? "Hide details" : "Details"} <ChevronDown size={12} className={isOpen ? "rotate-180" : ""}/></button>
            </div></div>
            <div className="mt-4"><div className="flex items-center justify-between text-[10px]"><span className="font-medium text-slate-600">{item.stage || label(item.status)}</span><span className="font-semibold tabular-nums">{Math.max(0,Math.min(100,Number(item.progress)||0))}%</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={"h-full rounded-full " + (item.status === "ready" ? "bg-emerald-500" : attention(item) ? "bg-rose-500" : "bg-blue-600")} style={{width:Math.max(0,Math.min(100,Number(item.progress)||0))+"%"}}/></div></div>
            {isOpen ? <div className="mt-4 grid gap-5 border-t border-slate-100 pt-4 lg:grid-cols-2"><div className="grid content-start gap-3"><h4 className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">Resource details</h4><div className="grid gap-3 sm:grid-cols-2"><div><p className="text-[9px] uppercase text-slate-400">Provider resource</p><p className="mt-1 break-all text-[10px] text-slate-700">{item.providerResourceId || "Not assigned"}</p></div><div><p className="text-[9px] uppercase text-slate-400">Public IPv4</p><p className="mt-1 break-all text-[10px] text-slate-700">{item.publicIpv4 || "Not assigned"}</p></div><div><p className="text-[9px] uppercase text-slate-400">Public IPv6</p><p className="mt-1 break-all text-[10px] text-slate-700">{item.publicIpv6 || "Not assigned"}</p></div><div><p className="text-[9px] uppercase text-slate-400">Created</p><p className="mt-1 text-[10px] text-slate-700">{when(item.createdAt)}</p></div></div>
              {item.nodeAgentUrl ? <a href={item.nodeAgentUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] font-semibold text-blue-700">Open Node Agent endpoint <ExternalLink size={10} className="inline"/></a> : null}
              {item.errorMessage || item.errorCode ? <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[10px] leading-5 text-rose-900"><strong>{item.errorCode || "Deployment error"}</strong><p>{item.errorMessage}</p></div> : null}
              {item.deploymentType === "codespaces" ? <p className="text-[10px] leading-5 text-amber-800">Codespaces is temporary compute. The node process and local data depend on the workspace remaining available.</p> : null}
              {item.deploymentType !== "codespaces" && item.providerResourceId && item.status !== "deleted" ? <button type="button" onClick={() => { setDeleteId(item.id); setDeleteChecked(false); }} className="inline-flex min-h-9 items-center gap-2 justify-self-start rounded-lg border border-rose-200 px-3 text-[10px] font-semibold text-rose-700"><AlertTriangle size={12}/> Delete cloud server</button> : null}
            </div><div><h4 className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">Deployment activity · {item.events?.length || 0} events</h4>{item.events?.length ? <ol className="mt-3 space-y-3">{item.events.slice().reverse().map((event,i) => <li key={item.id+"-"+i} className="flex gap-2.5"><span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-blue-500"/><div><p className="text-[10px] leading-5 text-slate-700">{event.message}</p><p className="text-[9px] text-slate-400">{when(event.createdAt)} · {event.type.replaceAll("_"," ")}</p></div></li>)}</ol> : <p className="mt-3 text-[10px] text-slate-500">No event history has been recorded for this resource.</p>}</div></div> : null}
          </article>;
        })}
      </div> : <div className="px-5 py-12 text-center"><Server size={22} className="mx-auto text-slate-300"/><h3 className="mt-3 text-sm font-semibold text-slate-900">{deployments.length ? "No matching deployments" : "No node deployments yet"}</h3><p className="mt-1 text-[11px] text-slate-500">{deployments.length ? "Try another search or status filter." : "Connect a provider and start a deployment. New jobs appear here as the control plane records progress."}</p>{deployments.length ? <button type="button" onClick={() => { setSearch(""); setFilter("all"); setProviderFilter("all"); setRuntimeFilter("all"); setSortMode("newest"); }} className="mt-3 text-[10px] font-semibold text-blue-700">Clear all filters</button> : <div className="mt-4 flex justify-center gap-2"><Link href="/providers" className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-semibold">Connect provider</Link><Link href="/deploy" className="rounded-lg bg-slate-950 px-3 py-2 text-[10px] font-semibold text-white">Deploy node</Link></div>}</div>}
      <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 px-4 py-3 text-[9px] text-slate-400"><span>Last updated {when(updatedAt)}</span><span>{autoRefresh ? "Automatic refresh · 15 seconds" : "Automatic refresh paused"}</span></div>
    </section> : null}

    {activeTab === "activity" ? <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500"><Activity size={14}/> Fleet events</div><h2 className="mt-1.5 text-base font-semibold text-slate-950">Recent operations</h2><p className="mt-1 text-[11px] text-slate-500">Latest events actually recorded by the deployment service.</p></div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[9px] font-semibold text-slate-600">{activity.length} latest events</span>
      </div>
      {activity.length ? <ol className="mt-4 divide-y divide-slate-100">
        {activity.map((event, index) => <li key={event.deploymentId + "-" + event.createdAt + "-" + index} className="flex items-start gap-3 py-3 first:pt-1 last:pb-0">
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-blue-500"/>
          <div className="min-w-0 flex-1"><p className="text-[11px] leading-5 text-slate-800">{event.message}</p><p className="mt-1 text-[9px] text-slate-400">{event.provider} · {event.type.replaceAll("_", " ")} · {when(event.createdAt)}</p></div>
          <button type="button" onClick={() => { setActiveTab("deployments"); setSearch(""); setFilter("all"); setProviderFilter("all"); setRuntimeFilter("all"); setSortMode("newest"); setExpanded(event.deploymentId); window.setTimeout(() => document.getElementById("deployment-" + event.deploymentId)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80); }} className="shrink-0 text-[9px] font-semibold text-blue-700 hover:text-blue-900">View node</button>
        </li>)}
      </ol> : <p className="mt-4 rounded-xl bg-slate-50 px-3 py-5 text-center text-[10px] text-slate-500">The deployment service has not recorded any events yet.</p>}
    </section> : null}

    {activeTab === "nodes" ? <section id="agent-access" className="mt-5 scroll-mt-24 rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500"><LockKeyhole size={14}/> Host-level operations</div><h2 className="mt-1.5 text-base font-semibold text-slate-950">Node Agent access</h2><p className="mt-1 max-w-2xl text-[11px] leading-5 text-slate-500">Sign in to a specific node to inspect its actual runtime, logs and identity. Agent bearer credentials stay in page memory and are not persisted in browser storage.</p></div>
        {agentMode === "ready" ? <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void refreshAgent()} disabled={agentBusy} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold"><RefreshCw size={12} className={agentBusy ? "animate-spin" : ""}/> Refresh host</button><button type="button" onClick={() => void disconnect()} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold"><LogOut size={12}/> Disconnect</button></div> : null}
      </div>
      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(260px,.72fr)_minmax(0,1.28fr)]">
        <div className="space-y-3"><label htmlFor="agent-url" className="block text-[10px] font-semibold text-slate-700">Node Agent address</label><div className="flex gap-2"><input id="agent-url" type="url" value={endpoint} onChange={event => { setAgentToken(""); setAgentMode("idle"); setAgentError(""); setNode(null); setBootstrap(null); setMetadata(null); setLogs(""); setEndpoint(event.target.value); }} placeholder="https://your-node-agent.example" className="min-h-10 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-blue-500"/><button type="button" onClick={() => void connect()} disabled={!endpoint.trim() || agentMode === "checking"} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">{agentMode === "checking" ? <LoaderCircle size={13} className="animate-spin"/> : <Wifi size={13}/>} Connect</button></div>
          <p className="text-[10px] leading-5 text-slate-500">Use “Manage node” from a deployment or enter an existing Agent URL. The host must allow the Evechain portal origin in its Agent CORS settings.</p>
          {agentMode === "checking" ? <p className="flex items-center gap-2 rounded-lg bg-blue-50 p-2.5 text-[10px] text-blue-800"><LoaderCircle size={12} className="animate-spin"/> Checking Agent API…</p> : null}

          {agentMode === "login" || agentMode === "setup" || agentMode === "recover" ? <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            {agentMode === "login" ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); void auth("/api/session", { password }); }}><h3 className="text-xs font-semibold text-slate-900">Node administrator sign-in</h3><p className="text-[10px] leading-5 text-slate-500">This is the password configured on the Node Agent, not your Evechain account password.</p><input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required placeholder="Node administrator password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/><button type="submit" disabled={!password || agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">{agentBusy ? "Signing in…" : "Sign in"}</button>{recoveryEnabled ? <button type="button" onClick={() => { setAgentMode("recover"); setAgentError(""); }} className="ml-2 text-[10px] font-semibold text-blue-700">Use recovery code</button> : null}</form> :
              agentMode === "setup" ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (newPassword !== confirmPassword) { setAgentError("Passwords do not match."); return; } void auth("/api/setup", { token: setupCode, password: newPassword }); }}><h3 className="text-xs font-semibold text-slate-900">First administrator setup</h3><p className="text-[10px] leading-5 text-slate-500">Enter the one-time setup token issued to this Agent. Passwords must contain at least 20 characters.</p><input type="password" value={setupCode} onChange={event => setSetupCode(event.target.value)} required placeholder="One-time setup token" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/><input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={20} required placeholder="New administrator password (20+ characters)" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/><input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={20} required placeholder="Confirm password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/><button type="submit" disabled={!setupCode || newPassword.length < 20 || agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">Create administrator</button></form> :
              <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (newPassword !== confirmPassword) { setAgentError("Passwords do not match."); return; } void auth("/api/recover", { token: recoveryCode, password: newPassword }); }}><h3 className="text-xs font-semibold text-slate-900">Recover administrator access</h3><p className="text-[10px] leading-5 text-slate-500">The one-time recovery token is consumed when accepted. Choose a new password of at least 20 characters.</p><input type="password" value={recoveryCode} onChange={event => setRecoveryCode(event.target.value)} required placeholder="Recovery token" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/><input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={20} required placeholder="New administrator password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/><input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={20} required placeholder="Confirm password" className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"/><button type="submit" disabled={!recoveryCode || newPassword.length < 20 || agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white disabled:opacity-50">Reset password</button><button type="button" onClick={() => setAgentMode("login")} className="ml-2 text-[10px] font-semibold text-blue-700">Back to sign in</button></form>}

          </div> : null}
        </div>
        <div className="min-w-0">
          {agentMode === "ready" && (node || bootstrap) ? <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-slate-950">{node?.nodeName || "Node Agent"}</h3><span className={"rounded-full border px-2 py-1 text-[9px] font-bold " + (node?.running ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-100 text-slate-600")}>{node?.running ? "Process running" : node?.provisioned ? "Process stopped" : "Not provisioned"}</span></div><p className="mt-1 break-all text-[10px] text-slate-500">{endpoint}</p></div>
              {node?.provisioned ? <div className="flex flex-wrap gap-2">{!node.running ? <button type="button" onClick={() => void runAction("start")} disabled={agentBusy} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-[10px] font-semibold text-white"><Play size={12}/> Start</button> : <><button type="button" onClick={() => setConfirmAction("restart")} disabled={agentBusy} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold"><RotateCw size={12}/> Restart</button><button type="button" onClick={() => setConfirmAction("stop")} disabled={agentBusy} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-[10px] font-semibold text-rose-700"><Pause size={12}/> Stop</button></>}</div> : null}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Ledger height</p><p className="mt-1 text-lg font-semibold text-slate-900">{typeof node?.health?.height === "number" ? node.health.height.toLocaleString() : "—"}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Connected peers</p><p className="mt-1 text-lg font-semibold text-slate-900">{typeof node?.health?.connected_peers === "number" ? node.health.connected_peers : "—"}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Runtime health</p><p className="mt-1 text-sm font-semibold text-slate-900">{node?.health?.healthy === true ? "Healthy" : node?.running ? "Degraded" : "Stopped"}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase text-slate-400">Signer role</p><p className="mt-1 text-sm font-semibold text-slate-900">{node?.signer === false ? "Non-signing" : node?.signer === true ? "Signer" : "—"}</p></div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3"><h4 className="flex items-center gap-2 text-[10px] font-bold uppercase text-slate-600"><Database size={13}/> Core & Beta trust</h4>
                <div className="mt-3 space-y-2 text-[10px]"><div className="flex justify-between gap-2"><span className="text-slate-500">Core build</span><b className={bootstrap?.core?.ready ? "text-emerald-700" : "text-amber-700"}>{bootstrap?.core?.ready ? "Verified" : "Not ready"}</b></div><div className="flex justify-between gap-2"><span className="text-slate-500">Canonical Beta</span><b className={networkReady ? "text-emerald-700" : "text-amber-700"}>{networkReady ? "Verified" : "Pending"}</b></div><div className="flex justify-between gap-2"><span className="text-slate-500">Profile</span><b>{bootstrap?.network?.profile || node?.profile || "—"}</b></div><div className="flex justify-between gap-2"><span className="text-slate-500">Protocol</span><b>{bootstrap?.network?.protocolVersion || node?.protocolVersion || "—"}</b></div><div className="flex justify-between gap-2"><span className="text-slate-500">Genesis signers</span><b>{bootstrap?.network?.activeSigners ?? node?.activeSigners ?? "—"}</b></div><div className="break-all border-t border-slate-100 pt-2 text-slate-500">Genesis commitment <span className="font-mono text-[9px] text-slate-700">{bootstrap?.network?.genesisCommitment || node?.genesisCommitment || "Not verified"}</span></div>{bootstrap?.network?.reason || bootstrap?.core?.reason ? <p className="rounded-lg bg-amber-50 p-2 leading-5 text-amber-900">{bootstrap?.network?.reason || bootstrap?.core?.reason}</p> : null}</div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3"><h4 className="flex items-center gap-2 text-[10px] font-bold uppercase text-slate-600"><Network size={13}/> Node identity</h4>{node?.provisioned ? <div className="mt-3 space-y-2 text-[10px]"><div><div className="flex items-center justify-between gap-2"><p className="text-slate-500">Node ID</p>{(node.nodeId || metadata?.node_id) ? <button type="button" onClick={() => void copyIdentity(node.nodeId || metadata?.node_id || "", "Node ID")} className="inline-flex items-center gap-1 text-[9px] font-semibold text-blue-700"><Copy size={10}/> Copy</button> : null}</div><p className="break-all font-mono text-[9px]">{node.nodeId || metadata?.node_id || "—"}</p></div><div><div className="flex items-center justify-between gap-2"><p className="text-slate-500">Peer ID</p>{(node.peerId || metadata?.peer_id) ? <button type="button" onClick={() => void copyIdentity(node.peerId || metadata?.peer_id || "", "Peer ID")} className="inline-flex items-center gap-1 text-[9px] font-semibold text-blue-700"><Copy size={10}/> Copy</button> : null}</div><p className="break-all font-mono text-[9px]">{node.peerId || metadata?.peer_id || "—"}</p></div><div className="flex justify-between gap-2 border-t border-slate-100 pt-2"><span className="text-slate-500">Manifest approved</span><b>{node.manifestApproved ? "Yes" : "No"}</b></div><div className="flex justify-between gap-2"><span className="text-slate-500">Storage / WAL</span><b className={node.health?.storage_ok === true && node.health?.wal_consistency_ok === true ? "text-emerald-700" : "text-amber-700"}>{node.health ? (node.health.storage_ok === true && node.health.wal_consistency_ok === true ? "Healthy" : "Check required") : "Unavailable"}</b></div></div> : <p className="mt-3 text-[10px] text-slate-500">No local node identity is provisioned on this Agent.</p>}</div>
            </div>
            {node?.lastError ? <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-5 text-amber-900"><b>Last node error</b><br/>{node.lastError}</p> : null}
            {node?.provisioned ? <div className="rounded-xl border border-slate-200 p-3"><div className="flex items-center justify-between gap-2"><div><h4 className="text-[10px] font-bold uppercase text-slate-600">Signed network manifest</h4><p className="mt-1 text-[10px] leading-5 text-slate-500">The Agent validates the manifest against this node’s genesis, identity and quorum approval before install.</p></div><FileCheck2 size={16} className="text-slate-400"/></div><div className="mt-3 flex flex-col gap-2 sm:flex-row"><input type="file" accept=".json,application/json" onChange={event => setManifest(event.target.files?.[0] || null)} className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-200 p-2 text-[10px]"/><button type="button" onClick={() => void installManifest()} disabled={!manifest || manifestBusy || agentBusy} className="min-h-10 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold disabled:opacity-50">{manifestBusy ? "Verifying…" : "Verify & install"}</button></div></div> : null}
            <div className="rounded-xl border border-slate-200 p-3"><div className="flex items-center justify-between gap-2"><h4 className="text-[10px] font-bold uppercase text-slate-600">Recent runtime logs</h4><div className="flex items-center gap-3"><button type="button" onClick={downloadLogs} disabled={!logs} className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 disabled:opacity-40"><Download size={11}/> Download</button><button type="button" onClick={() => void refreshAgent()} disabled={agentBusy} className="text-[10px] font-semibold text-blue-700">Reload</button></div></div><pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 font-mono text-[9px] leading-5 text-slate-200">{logs ? logs.slice(-16000) : "No runtime logs returned by the Agent."}</pre></div>
            {agentBusy ? <p className="flex items-center gap-2 text-[10px] text-slate-500"><LoaderCircle size={12} className="animate-spin"/> Waiting for the Node Agent…</p> : null}
          </div> : <div className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 px-5 py-8 text-center"><LockKeyhole size={22} className="text-slate-300"/><h3 className="mt-3 text-xs font-semibold text-slate-800">No host session connected</h3><p className="mt-1 max-w-md text-[10px] leading-5 text-slate-500">Choose a deployment above or enter an Agent address. Runtime metrics and process controls are shown only after the Agent accepts administrator authentication.</p></div>}
        </div>
      </div>
      {agentError ? <p className="mx-4 mt-3 text-[10px] leading-5 text-rose-700 sm:mx-5" role="alert">{agentError}</p> : null}
      {agentNotice ? <p className="mx-4 mt-3 text-[10px] leading-5 text-emerald-700 sm:mx-5" role="status">{agentNotice}</p> : null}
      {clipboardNotice ? <p className="mx-4 mt-2 text-[10px] leading-5 text-slate-500 sm:mx-5" role="status">{clipboardNotice}</p> : null}
      {agentError || agentNotice ? <div className="border-t border-slate-100 px-4 pb-4 pt-3 sm:px-5"><EveIntelligenceInsight kind={agentError ? "error" : "success"} title={agentError ? "Node Agent operation needs attention" : "Node Agent operation confirmed"} message={agentError || agentNotice} page="/console" context={{ source: "operator_console", nodeId: node?.nodeId || null, networkId: node?.networkId || null, profile: node?.profile || null, provisioned: node?.provisioned === true, running: node?.running === true }} compact/></div> : null}
    </section> : null}

    {deleteId ? <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4"><section role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><h2 className="text-sm font-semibold text-slate-950">Delete cloud server?</h2><p className="mt-2 text-[11px] leading-5 text-slate-600">This requests deletion from the provider. The node’s local ledger and identity may be permanently lost if not backed up.</p><p className="mt-3 break-all rounded-lg bg-slate-50 p-3 font-mono text-[10px]">{selectedForDelete?.id || deleteId}</p><label className="mt-3 flex items-start gap-2 text-[10px] leading-5"><input type="checkbox" checked={deleteChecked} onChange={event => setDeleteChecked(event.target.checked)} className="mt-1 size-4 accent-rose-700"/>I understand that the provider resource and unsaved node data may be deleted.</label><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => { setDeleteId(null); setDeleteChecked(false); }} className="min-h-9 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold">Cancel</button><button type="button" onClick={() => void deleteDeployment(deleteId)} disabled={!deleteChecked || deleting} className="min-h-9 rounded-lg bg-rose-700 px-3 text-[10px] font-semibold text-white disabled:opacity-40">{deleting ? "Deleting…" : "Delete server"}</button></div></section></div> : null}
    {confirmAction ? <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4"><section role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><h2 className="text-sm font-semibold text-slate-950">{confirmAction === "stop" ? "Stop this node?" : "Restart this node?"}</h2><p className="mt-2 text-[11px] leading-5 text-slate-600">{confirmAction === "stop" ? "The node process will stop. The cloud server and its data will remain." : "The node will stop and start again, interrupting network connectivity briefly."}</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setConfirmAction(null)} className="min-h-9 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold">Cancel</button><button type="button" onClick={() => void runAction(confirmAction)} disabled={agentBusy} className="min-h-9 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white">Confirm {confirmAction}</button></div></section></div> : null}
  </main>;
}
