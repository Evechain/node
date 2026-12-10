"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, AlertTriangle, ArrowDownUp, ArrowRight, ArrowUpRight, BarChart3, Bot,
  CheckCircle2, ChevronDown, ChevronRight, Circle, Clock3, Cloud, Copy,
  Database, Download, ExternalLink, Filter, Gauge, HardDrive, Layers3,
  ListFilter, LoaderCircle, Radio, RefreshCw, Search, Server, ShieldCheck,
  Signal, SlidersHorizontal, TerminalSquare, Wifi, XCircle, Zap
} from "lucide-react";
import OperationOverlay from "./operation-overlay";
import ProviderLogo from "./provider-logo";

type Readiness = {
  databaseReady?: boolean;
  betaBootstrapReady?: boolean;
  provisioningEnabled?: boolean;
  ready?: boolean;
  checkedAt?: string;
  reason?: string;
  code?: string;
};

type DeploymentEvent = { type: string; message: string; createdAt: string };
type Deployment = {
  id: string;
  provider: string;
  status: string;
  progress: number;
  region: string;
  plan: string;
  providerResourceId?: string | null;
  publicIpv4?: string | null;
  publicIpv6?: string | null;
  nodeAgentUrl?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  deletedAt?: string | null;
  events: DeploymentEvent[];
  deploymentType?: "codespaces" | "temporary_runtime";
  codespaceName?: string;
  stage?: string;
  message?: string;
  diagnosticOutput?: string;
  diagnosticSource?: string;
  diagnosticUpdatedAt?: number | null;
  stageStartedAt?: number | null;
};

type ConnectedProvider = {
  id: string;
  name: string;
  catalogMode: "plans" | "inventory" | "notebooks" | "sandboxes";
  accountLabel?: string | null;
  connectedAt?: number;
  updatedAt?: number;
  verifiedAt?: number;
  serverProvisioning: boolean;
  canRunNode: boolean;
  isNotebookRuntime: boolean;
  isSandboxRuntime: boolean;
  manageUrl: string;
};

type PreflightCheck = { id: string; label: string; ready: boolean; message: string };
type LaunchFeedback = {
  loading?: boolean;
  providerVerified?: boolean;
  bestEffort?: boolean;
  runtimeWarning?: string | null;
  runtimeType?: string;
  regionsAvailable?: number | null;
  machinePlansAvailable?: number | null;
  error?: string;
  code?: string;
  checks?: PreflightCheck[];
  blockers?: string[];
  noServerCreated?: boolean;
  chargesIncurred?: boolean;
};

type ViewTab = "overview" | "deployments" | "activity" | "providers";
type StatusFilter = "all" | "active" | "ready" | "failed" | "deleted";
type SortMode = "newest" | "oldest" | "progress";

const NODE_STEPS = [
  { id: "validating_request", label: "Validating deployment", description: "Checking provider, region, machine size and deployment requirements" },
  { id: "authorizing_provider", label: "Connecting to provider", description: "Checking the saved provider authorization and deployment permissions" },
  { id: "creating_server", label: "Creating your server", description: "Requesting the selected VM in your provider account" },
  { id: "server_created", label: "Server created", description: "Confirming the provider resource ID and reachable server address" },
  { id: "bootstrapping_os", label: "Preparing the server", description: "Updating the operating system and installing required packages" },
  { id: "installing_dependencies", label: "Installing dependencies", description: "Installing the compiler, runtime and system libraries" },
  { id: "building_core", label: "Compiling Evechain Core", description: "Building the pinned Core revision and checking its required commands" },
  { id: "installing_node_agent", label: "Installing Evechain Node Agent", description: "Installing the node service and secure management agent" },
  { id: "verifying_beta_network", label: "Verifying Beta network", description: "Checking the canonical genesis, network ID, commitment and approved peers" },
  { id: "creating_node_identity", label: "Creating node identity", description: "Creating a non-signing node identity and persistent ledger directory" },
  { id: "configuring_rpc", label: "Setting up your RPC node", description: "Applying the verified RPC endpoint, TLS and P2P configuration" },
  { id: "starting_node", label: "Starting your node", description: "Starting the non-signing Beta Full Node service" },
  { id: "waiting_for_sync", label: "Connecting and synchronizing", description: "Checking real peers, network identity and ledger synchronization" }
];

const TEMPORARY_RUNTIME_STEPS = [
  { id: "runtime", label: "Initialize temporary runtime", description: "Start the selected Daytona sandbox or private Kaggle notebook for this node deployment." },
  { id: "network", label: "Resolve external network access", description: "Download the pinned bootstrap and recover from temporary DNS or network interruptions." },
  { id: "environment", label: "Prepare the build environment", description: "Check the toolchain and install required runtime and system dependencies." },
  { id: "sources", label: "Fetch pinned source revisions", description: "Retrieve the exact Evechain Core and Node Agent commits for this deployment." },
  { id: "build", label: "Compile Evechain Core", description: "Build the pinned Core release binary inside this deployment's own runtime." },
  { id: "trust", label: "Verify Beta network configuration", description: "Check the canonical network ID, genesis commitment and approved bootstrap peers." },
  { id: "identity", label: "Create the node identity", description: "Create a non-signing node identity and initialize this node's local state." },
  { id: "start", label: "Start and verify the node", description: "Start this node process and confirm its local health endpoint." }
] as const;

const TEMPORARY_RUNTIME_STAGE_INDEX: Record<string, number> = {
  starting_runtime: 0,
  notebook_submitted: 0,
  notebook_running: 0,
  waiting_for_network: 1,
  waiting_for_bootstrap_network: 1,
  network_unavailable: 1,
  preparing_runtime: 2,
  fetching_sources: 3,
  building_core: 4,
  verifying_beta_network: 5,
  beta_trust_not_configured: 5,
  creating_node_identity: 6,
  node_running: 7,
  node_process_stopped: 7,
  temporary_runtime_stopped: 7,
  temporary_runtime_missing: 7,
  kaggle_session_ended: 1,
  kaggle_bootstrap_failed: 1,
  bootstrap_failed: 2,
  launch_failed: 0
};

const STAGE_INDEX = new Map<string, number>(NODE_STEPS.map((step, index): [string, number] => [step.id, index]));

function stageIndex(status: string) {
  if (status === "ready") return NODE_STEPS.length;
  return STAGE_INDEX.get(status) ?? -1;
}

function isFailed(status: string) {
  return status === "failed" || status === "cleanup_required";
}

function isBlocked(status: string) {
  return status === "blocked";
}

function isDeleted(status: string) {
  return status === "deleted";
}

function isActive(status: string) {
  return status !== "ready" && !isFailed(status) && !isBlocked(status) && !isDeleted(status);
}

function displayStatus(status: string) {
  if (status === "ready") return "Node is live";
  if (status === "queued") return "Waiting for agent";
  if (status === "running") return "Deployment running";
  if (status === "blocked") return "Deployment blocked";
  if (status === "failed") return "Deployment failed";
  if (status === "cleanup_required") return "Cleanup required";
  if (status === "deleted") return "Server deleted";
  return status.replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function formatTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit"
  });
}

function timeAgo(value?: string | null) {
  if (!value) return "No recent activity";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Recently";
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const absolute = Math.abs(seconds);
  const unit = absolute < 60 ? "second" : absolute < 3600 ? "minute" : absolute < 86400 ? "hour" : "day";
  const divisor = unit === "second" ? 1 : unit === "minute" ? 60 : unit === "hour" ? 3600 : 86400;
  const amount = Math.round(seconds / divisor);
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(amount, unit as Intl.RelativeTimeFormatUnit);
}

function statusClasses(status: string) {
  if (status === "ready") return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (isFailed(status)) return "border-rose-200 bg-rose-50 text-rose-800";
  if (isBlocked(status)) return "border-amber-200 bg-amber-50 text-amber-900";
  if (isDeleted(status)) return "border-slate-200 bg-slate-100 text-slate-600";
  return "border-blue-200 bg-blue-50 text-blue-800";
}

function statusIcon(status: string) {
  if (status === "ready") return CheckCircle2;
  if (isFailed(status)) return XCircle;
  if (isBlocked(status)) return AlertTriangle;
  if (isDeleted(status)) return Circle;
  return LoaderCircle;
}

function codespacesStatusLabel(status: string) {
  if (status === "queued") return "Waiting for Codespace agent";
  if (status === "running") return "Building and starting node";
  if (status === "ready") return "Node process ready";
  if (status === "blocked") return "Blocked by network configuration";
  if (status === "failed") return "Deployment failed";
  return displayStatus(status);
}

function codespacesStageLabel(stage: string) {
  const labels: Record<string, string> = {
    waiting_for_agent: "Waiting for the Codespaces agent",
    starting_runtime: "Starting the connected build runner",
    notebook_submitted: "Submitting the private build runner",
    notebook_running: "Starting the build runner",
    preparing_runtime: "Preparing the execution environment",
    fetching_sources: "Retrieving pinned source revisions",
    building_core: "Compiling Evechain Core",
    core_build_failed_retryable: "Retrying the Core build",
    exposing_network_ports: "Configuring node network access",
    port_visibility_manual: "Network port visibility needs review",
    verifying_beta_network: "Verifying the Beta network",
    beta_trust_not_configured: "Beta network configuration required",
    creating_node_identity: "Creating the node identity",
    beta_node_creation_failed: "Node creation failed",
    beta_node_creation_failed_retryable: "Retrying node creation",
    node_state_missing: "Node state was not created",
    node_state_missing_retryable: "Retrying node state creation",
    starting_node: "Starting the node process",
    node_starting: "Checking Core readiness",
    node_restarting: "Restoring the node process",
    node_not_running: "Node did not remain running",
    node_not_running_retryable: "Retrying node startup",
    node_process_started: "Node process started",
    node_running: "Node process running",
    waiting_for_peers: "Waiting for peer connections",
    node_online_syncing: "Node online · peer checks passed",
    node_health_degraded: "Core health check needs attention",
    node_startup_timeout: "Node readiness timed out",
    node_process_stopped: "Node process stopped",
    node_stopped: "Node process stopped",
    deployment_retry_wait: "Automatic retry scheduled",
    deployment_timeout: "Deployment timed out",
    deployment_attempts_exhausted: "Deployment stopped after retries",
    queue_expired: "Deployment request expired",
    launch_failed: "Build runner could not be started",
    deployment_failed: "Deployment failed"
  };
  return labels[stage] || String(stage || "working").replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

const CODESPACES_ROADMAP = [
  {
    id: "request",
    label: "Accept the deployment request",
    description: "Verify the selected workspace and reserve the request for its connected deployment agent.",
    stages: ["waiting_for_agent", "queue_expired"]
  },
  {
    id: "runner",
    label: "Start the connected build runner",
    description: "Submit and start the private runtime that will execute the Evechain Core build.",
    stages: ["starting_runtime", "notebook_submitted", "launch_failed"]
  },
  {
    id: "runtime",
    label: "Prepare the build environment",
    description: "Initialize the runtime and verify that the required execution tools are available.",
    stages: ["preparing_runtime", "notebook_running", "status_tracking_degraded"]
  },
  {
    id: "build",
    label: "Fetch sources and compile Evechain Core",
    description: "Retrieve the pinned Core revision, install required build dependencies, compile the release binary and verify the build.",
    stages: ["fetching_sources", "building_core", "core_build_failed_retryable", "kaggle_bootstrap_failed"]
  },
  {
    id: "network",
    label: "Verify Beta network configuration",
    description: "Check the canonical network ID, genesis commitment and approved bootstrap peers, then configure the network access supported by this runtime.",
    stages: ["exposing_network_ports", "port_visibility_manual", "verifying_beta_network", "beta_trust_not_configured"]
  },
  {
    id: "identity",
    label: "Create node identity and local state",
    description: "Provision the non-signing node identity and initialize its persistent node data.",
    stages: ["creating_node_identity", "beta_node_creation_failed", "beta_node_creation_failed_retryable", "node_state_missing", "node_state_missing_retryable"]
  },
  {
    id: "start",
    label: "Start the node and management services",
    description: "Launch the Evechain node process and confirm that the Node Agent can manage it.",
    stages: ["starting_node", "node_starting", "node_restarting", "node_process_started", "node_running", "node_not_running", "node_not_running_retryable"]
  },
  {
    id: "health",
    label: "Verify node health and peer connectivity",
    description: "Check Core health, readiness and active peer connections before reporting the node as ready.",
    stages: ["waiting_for_peers", "node_online_syncing", "node_health_degraded", "node_startup_timeout", "node_process_stopped", "node_stopped"]
  }
] as const;

function codespacesRoadmapIndex(stage: string) {
  return CODESPACES_ROADMAP.findIndex(step => (step.stages as readonly string[]).includes(stage));
}

type RoadmapStep = {
  id: string;
  label: string;
  description: string;
  stages?: readonly string[];
};

function roadmapStepsFor(deployment: Deployment): readonly RoadmapStep[] {
  if (deployment.deploymentType === "codespaces") return CODESPACES_ROADMAP;
  if (deployment.deploymentType === "temporary_runtime") return TEMPORARY_RUNTIME_STEPS;
  return NODE_STEPS;
}

function roadmapIndexFor(deployment: Deployment): number {
  if (deployment.status === "ready") return roadmapStepsFor(deployment).length;
  if (deployment.deploymentType === "codespaces") {
    return codespacesRoadmapIndex(deployment.stage || "");
  }
  if (deployment.deploymentType === "temporary_runtime") {
    const index = TEMPORARY_RUNTIME_STAGE_INDEX[deployment.stage || ""];
    if (typeof index === "number") return index;
    return deployment.status === "queued" ? 0 : -1;
  }
  const direct = stageIndex(deployment.status);
  if (direct >= 0) return direct;
  for (let index = (deployment.events || []).length - 1; index >= 0; index -= 1) {
    const eventIndex = STAGE_INDEX.get(deployment.events[index].type);
    if (eventIndex !== undefined) return eventIndex;
  }
  return -1;
}

const CODESPACES_ATTENTION_STAGES = new Set(["port_visibility_manual", "node_health_degraded"]);

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  return "\"" + text.replaceAll("\"", "\"\"") + "\"";
}

function exportDeployments(rows: Deployment[]) {
  const headers = [
    "Deployment ID", "Provider", "Status", "Progress", "Region", "Plan",
    "Provider Resource ID", "IPv4", "IPv6", "Node Agent URL",
    "Created At", "Updated At", "Completed At", "Error Code", "Error Message"
  ];
  const lines = [
    headers.map(csvCell).join(","),
    ...rows.map(row => [
      row.id, row.provider, row.status, row.progress, row.region, row.plan,
      row.providerResourceId, row.publicIpv4, row.publicIpv6, row.nodeAgentUrl,
      row.createdAt, row.updatedAt, row.completedAt, row.errorCode, row.errorMessage
    ].map(csvCell).join(","))
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "evechain-deployments-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function StatCard({
  label, value, detail, icon: Icon, tone = "slate"
}: {
  label: string; value: string | number; detail: string; icon: typeof Server; tone?: "slate" | "blue" | "green" | "rose";
}) {
  const tones = {
    slate: "bg-slate-100 text-slate-600",
    blue: "bg-blue-50 text-blue-700",
    green: "bg-emerald-50 text-emerald-700",
    rose: "bg-rose-50 text-rose-700"
  };
  return (
    <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-500">{label}</p>
          <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">{value}</p>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">{detail}</p>
        </div>
        <span className={"grid size-9 shrink-0 place-items-center rounded-xl " + tones[tone]}><Icon size={17}/></span>
      </div>
    </article>
  );
}

function ReadinessRow({
  label, description, ready, pending = false
}: {
  label: string; description: string; ready: boolean; pending?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 py-3">
      <span className={"mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg " + (ready ? "bg-emerald-50 text-emerald-700" : pending ? "bg-slate-100 text-slate-400" : "bg-amber-50 text-amber-700")}>
        {ready ? <CheckCircle2 size={14}/> : pending ? <Clock3 size={14}/> : <AlertTriangle size={14}/>}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-900">{label}</p>
        <p className="mt-0.5 text-[11px] leading-5 text-slate-500">{description}</p>
      </div>
      <span className={"shrink-0 text-[9px] font-bold uppercase tracking-[.08em] " + (ready ? "text-emerald-700" : pending ? "text-slate-400" : "text-amber-700")}>
        {ready ? "Ready" : pending ? "Checking" : "Blocked"}
      </span>
    </div>
  );
}

export default function DeploymentCenter() {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [connectedProviders, setConnectedProviders] = useState<ConnectedProvider[]>([]);
  const [launchFeedback, setLaunchFeedback] = useState<Record<string, LaunchFeedback>>({});
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [activeTab, setActiveTab] = useState<ViewTab>("overview");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [expandedDeployment, setExpandedDeployment] = useState<string | null>(null);
  const [selectedRoadmapItem, setSelectedRoadmapItem] = useState<{ deploymentId: string; stepId: string } | null>(null);
  const [copiedValue, setCopiedValue] = useState("");
  const [selectedError, setSelectedError] = useState<{ title: string; message: string; context?: Record<string, unknown> } | null>(null);
  const requestRunning = useRef(false);
  const deploymentsRef = useRef<Deployment[]>([]);
  const [liveSyncState, setLiveSyncState] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [liveCheckedAt, setLiveCheckedAt] = useState("");

  const loadData = useCallback(async (manual = false) => {
    if (requestRunning.current) return;
    requestRunning.current = true;
    if (manual) {
      setRefreshing(true);
      setError("");
      setHistoryError("");
    }
    try {
      const [capsResponse, initialHistoryResponse] = await Promise.all([
        fetch("/api/deployment/capabilities", { cache: "no-store" }),
        fetch("/api/deployments?limit=50", { cache: "no-store" })
      ]);
      const caps = await capsResponse.json().catch(() => ({}));
      let historyResponse = initialHistoryResponse;
      let history = await initialHistoryResponse.json().catch(() => ({}));
      const loadedRows = Array.isArray(history.deployments) ? history.deployments : [];
      const activeRuntimeProviders = new Set(
        loadedRows
          .filter((row: Deployment) => ["queued", "running", "ready"].includes(row.status))
          .map((row: Deployment) => row.provider)
      );
      const runtimeChecks = [
        ...(activeRuntimeProviders.has("daytona")
          ? [fetch("/api/providers/daytona/node", { cache: "no-store" })]
          : []),
        ...(activeRuntimeProviders.has("kaggle")
          ? [fetch("/api/providers/kaggle/node", { cache: "no-store" })]
          : [])
      ];
      if (runtimeChecks.length) {
        await Promise.allSettled(runtimeChecks);
        const refreshedHistory = await fetch("/api/deployments?limit=50", { cache: "no-store" });
        if (refreshedHistory.ok) {
          historyResponse = refreshedHistory;
          history = await refreshedHistory.json().catch(() => ({}));
        }
      }

      if (capsResponse.ok) {
        setReadiness(caps);
        setError("");
      } else {
        setError(caps.reason || caps.error || "Deployment readiness is unavailable.");
      }

      if (historyResponse.ok) {
        const nextDeployments = Array.isArray(history.deployments) ? history.deployments : [];
        deploymentsRef.current = nextDeployments;
        setDeployments(nextDeployments);
        setConnectedProviders(Array.isArray(history.connectedProviders) ? history.connectedProviders : []);
        setHistoryError("");
      } else {
        setHistoryError(history.error || "Your deployment history could not be loaded.");
      }
      setUpdatedAt(new Date().toISOString());
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Deployment information is unavailable.";
      setError(message);
      setHistoryError(message);
    } finally {
      requestRunning.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const onConnectionsChanged = () => { void loadData(true); };
    window.addEventListener("evechain-provider-connections-changed", onConnectionsChanged);
    return () => {
      window.removeEventListener("evechain-provider-connections-changed", onConnectionsChanged);
    };
  }, [loadData]);

  useEffect(() => {
    const deploymentId = selectedRoadmapItem?.deploymentId;
    if (!deploymentId) return;

    let stopped = false;
    let inFlight = false;

    const pollLiveTelemetry = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const selected = deploymentsRef.current.find(item => item.id === deploymentId);
        const providerRefreshPath = selected?.deploymentType === "temporary_runtime"
          ? selected.provider === "daytona"
            ? "/api/providers/daytona/node"
            : selected.provider === "kaggle"
              ? "/api/providers/kaggle/node"
              : ""
          : "";

        if (providerRefreshPath) {
          const providerResponse = await fetch(providerRefreshPath, { cache: "no-store" });
          if (!providerResponse.ok && providerResponse.status !== 404) {
            throw new Error("The temporary runtime status could not be refreshed.");
          }
        }

        const response = await fetch("/api/deployments?limit=50", { cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Live deployment telemetry is unavailable.");

        const nextDeployments = Array.isArray(payload.deployments) ? payload.deployments : [];
        deploymentsRef.current = nextDeployments;
        setDeployments(nextDeployments);
        setLiveCheckedAt(new Date().toISOString());
        setLiveSyncState("live");
      } catch {
        if (!stopped) setLiveSyncState("reconnecting");
      } finally {
        inFlight = false;
      }
    };

    setLiveSyncState("connecting");
    void pollLiveTelemetry();
    const poll = window.setInterval(() => { void pollLiveTelemetry(); }, 5000);
    return () => {
      stopped = true;
      window.clearInterval(poll);
    };
  }, [selectedRoadmapItem?.deploymentId]);

  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get("tab");
    if (requestedTab === "deployments") setActiveTab("deployments");
  }, []);

  useEffect(() => {
    const requestedProvider = new URLSearchParams(window.location.search).get("provider");
    if (!requestedProvider) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("connected-provider-" + requestedProvider)?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "center"
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [connectedProviders, activeTab]);

  async function runNodePreflight(provider: ConnectedProvider) {
    if (!provider.canRunNode) return;
    setLaunchFeedback(current => ({
      ...current,
      [provider.id]: { loading: true, error: "I'm contacting " + provider.name + " and checking the node launch requirements…" }
    }));
    try {
      const response = await fetch("/api/deployments", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ provider: provider.id }),
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      setLaunchFeedback(current => ({
        ...current,
        [provider.id]: {
          loading: false,
          providerVerified: Boolean(data.providerVerified),
          bestEffort: Boolean(data.bestEffort),
          runtimeWarning: data.runtimeWarning || null,
          runtimeType: data.runtimeType || "",
          regionsAvailable: data.regionsAvailable ?? null,
          machinePlansAvailable: data.machinePlansAvailable ?? null,
          checks: Array.isArray(data.checks) ? data.checks : [],
          blockers: Array.isArray(data.blockers) ? data.blockers : [],
          code: data.code || "",
          error: data.error || (response.ok ? "Preflight completed." : "The provider deployment is not ready."),
          noServerCreated: data.noServerCreated !== false,
          chargesIncurred: data.chargesIncurred === true
        }
      }));
      setUpdatedAt(new Date().toISOString());
    } catch (cause) {
      setLaunchFeedback(current => ({
        ...current,
        [provider.id]: {
          loading: false,
          error: cause instanceof Error ? cause.message : "Could not contact the deployment controller.",
          noServerCreated: true,
          chargesIncurred: false
        }
      }));
    }
  }

  async function copyText(value: string, key: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedValue(key);
      window.setTimeout(() => setCopiedValue(current => current === key ? "" : current), 1800);
    } catch {
      setCopiedValue("copy-unavailable");
      window.setTimeout(() => setCopiedValue(""), 1800);
    }
  }

  const counts = useMemo(() => ({
    total: deployments.length,
    active: deployments.filter(row => isActive(row.status)).length,
    live: deployments.filter(row => row.status === "ready").length,
    failed: deployments.filter(row => isFailed(row.status) || isBlocked(row.status)).length,
    deleted: deployments.filter(row => isDeleted(row.status)).length
  }), [deployments]);

  const overviewDeploymentItems = useMemo(() => {
    const active = deployments
      .filter(row => isActive(row.status))
      .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
    const recentFinished = deployments.filter(row => !isActive(row.status)).slice(0, 4);
    const seen = new Set(active.map(row => row.id));
    return [...active, ...recentFinished.filter(row => !seen.has(row.id))];
  }, [deployments]);

  const filteredDeployments = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = deployments.filter(row => {
      const matchesText = !needle || [
        row.id, row.provider, row.status, row.region, row.plan, row.codespaceName, row.stage,
        row.providerResourceId, row.publicIpv4, row.publicIpv6
      ].some(value => String(value || "").toLowerCase().includes(needle));
      const matchesProvider = providerFilter === "all" || row.provider === providerFilter;
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && isActive(row.status)) ||
        (statusFilter === "ready" && row.status === "ready") ||
        (statusFilter === "failed" && (isFailed(row.status) || isBlocked(row.status))) ||
        (statusFilter === "deleted" && isDeleted(row.status));
      return matchesText && matchesProvider && matchesStatus;
    });
    return rows.sort((left, right) => {
      if (sortMode === "progress") return right.progress - left.progress;
      const difference = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
      return sortMode === "oldest" ? difference : -difference;
    });
  }, [deployments, search, statusFilter, providerFilter, sortMode]);

  const activity = useMemo(() => deployments.flatMap(deployment =>
    (deployment.events || []).map(event => ({ ...event, deploymentId: deployment.id, provider: deployment.provider }))
  ).sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()), [deployments]);

  const sevenDayActivity = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (6 - index));
      return { key: date.toLocaleDateString(), label: date.toLocaleDateString(undefined, { weekday: "short" }), count: 0 };
    });
    const byDay = new Map(days.map(day => [day.key, day]));
    for (const deployment of deployments) {
      const date = new Date(deployment.createdAt);
      if (Number.isNaN(date.getTime())) continue;
      const day = byDay.get(date.toLocaleDateString());
      if (day) day.count += 1;
    }
    return days;
  }, [deployments]);

  const maxActivity = Math.max(1, ...sevenDayActivity.map(day => day.count));
  const readinessChecks = [
    {
      label: "Deployment database",
      description: readiness?.databaseReady ? "Account and deployment tables are responding." : "The deployment and account database must be available.",
      ready: readiness?.databaseReady === true
    },
    {
      label: "Trusted Beta bootstrap",
      description: readiness?.betaBootstrapReady ? "The pinned Beta network bootstrap package is configured." : "Canonical genesis, network commitment, software revisions and approved peers are still required.",
      ready: readiness?.betaBootstrapReady === true
    },
    {
      label: "Provider VM lifecycle",
      description: readiness?.provisioningEnabled ? "The end-to-end provider create and bootstrap controller is enabled." : "VM creation remains safely gated until provider lifecycle and node bootstrap acceptance checks pass.",
      ready: readiness?.provisioningEnabled === true
    }
  ];

  const tabs: { id: ViewTab; label: string; icon: typeof Activity; count?: number }[] = [
    { id: "overview", label: "Overview", icon: Gauge },
    { id: "deployments", label: "Deployments", icon: Layers3, count: deployments.length },
    { id: "activity", label: "Activity", icon: Activity, count: activity.length },
    { id: "providers", label: "Providers", icon: Cloud, count: connectedProviders.length }
  ];

  const activePreflight = Object.entries(launchFeedback).find(([, feedback]) => feedback.loading);
  const failedPreflight = Object.entries(launchFeedback).find(([, feedback]) =>
    !feedback.loading && Boolean(feedback.error) && (!feedback.providerVerified || Boolean(feedback.blockers?.length))
  );
  const failedPreflightProvider = failedPreflight
    ? connectedProviders.find(provider => provider.id === failedPreflight[0])
    : null;
  const failedPreflightMessage = failedPreflight
    ? [failedPreflight[1].code, failedPreflight[1].error, ...(failedPreflight[1].blockers || [])].filter(Boolean).join("\n")
    : "";
  const overlayHasError = Boolean(selectedError || failedPreflight || error || historyError);
  const overlayStatus = activePreflight ? "running" : overlayHasError ? "error" : null;
  const overlayTitle = selectedError?.title
    || (activePreflight ? "Checking provider readiness" : failedPreflight ? (failedPreflightProvider?.name || "Provider") + " check needs attention" : error ? "Deployment readiness unavailable" : historyError ? "Deployment history unavailable" : "Deployment needs attention");
  const overlayMessage = selectedError?.message
    || (activePreflight ? activePreflight[1].error || "I'm checking this provider's launch requirements." : failedPreflightMessage || error || historyError);

  function openDeployments(filter: StatusFilter = "all") {
    setStatusFilter(filter);
    setActiveTab("deployments");
  }

  function renderCodespacesDeploymentCard(deployment: Deployment) {
    const expanded = expandedDeployment === deployment.id;
    const StatusIcon = statusIcon(deployment.status);
    const active = isActive(deployment.status);
    const blocked = isBlocked(deployment.status);
    const failed = isFailed(deployment.status);
    const live = deployment.status === "ready";
    const roadmapIndex = codespacesRoadmapIndex(deployment.stage || "");
    const activeRoadmapIndex = live ? -1 : roadmapIndex;
    const completedRoadmapCount = live ? CODESPACES_ROADMAP.length : Math.max(0, activeRoadmapIndex);
    const agentUrl = deployment.codespaceName
      ? "https://" + deployment.codespaceName + "-8787.app.github.dev"
      : "";
    return (
      <article key={deployment.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl border border-slate-100 bg-slate-50">
                <ProviderLogo id="github-codespaces" name="GitHub Codespaces" size={24}/>
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">GitHub Codespaces</span>
                  <span className={"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-bold " + statusClasses(deployment.status)}>
                    <StatusIcon size={11} className={active ? "animate-spin" : ""}/>
                    {codespacesStatusLabel(deployment.status)}
                  </span>
                </div>
                <h3 className="mt-1 break-all text-sm font-semibold text-slate-950">{deployment.codespaceName || "Selected Codespace"}</h3>
                <p className="mt-1 break-all text-[10px] text-slate-500">Job {deployment.id} <span className="px-1">·</span> {timeAgo(deployment.updatedAt)}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExpandedDeployment(expanded ? null : deployment.id)}
              aria-expanded={expanded}
              className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              {expanded ? "Hide details" : "Details"} <ChevronDown size={13} className={expanded ? "rotate-180" : ""}/>
            </button>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between gap-3 text-[10px]">
              <span className="font-semibold text-slate-600">{codespacesStageLabel(deployment.stage || "")}</span>
              <span className="font-bold tabular-nums text-slate-700">{deployment.progress}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={"h-full rounded-full transition-[width] duration-500 " + (deployment.status === "ready" ? "bg-emerald-500" : failed ? "bg-rose-500" : blocked ? "bg-amber-500" : "bg-blue-600")} style={{ width: Math.max(0, Math.min(100, deployment.progress)) + "%" }}/>
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-[9px] tabular-nums text-slate-400">
              <span>Requested {formatDate(deployment.createdAt)}</span>
              <span>Updated {formatDate(deployment.updatedAt)}</span>
            </div>
          </div>

          <p className="mt-4 text-[11px] leading-5 text-slate-700">{deployment.message || "Evechain is tracking this Codespaces node deployment."}</p>
          {deployment.status === "queued" ? <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[10px] leading-5 text-slate-600">Keep this Codespace running. Its outbound agent will claim the request and start the Core build.</p> : null}
          {deployment.status === "running" ? <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[10px] leading-5 text-slate-600">The build and node startup are running inside this Codespace. GitHub controls its active lifetime and may stop it.</p> : null}
          {blocked ? <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2.5 text-[10px] leading-5 text-amber-900">The agent completed its checks but did not activate a shared Beta node. Review the required canonical network configuration before retrying.</p> : null}
          {failed ? <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2.5 text-[10px] leading-5 text-rose-900">The Codespaces deployment did not complete. Open the deployment workspace and Codespace terminal to inspect the reported error.</p> : null}
          {deployment.status === "ready" ? <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-[10px] leading-5 text-emerald-900">The Codespace agent reports that the node process reached its ready state. Codespaces remains a temporary runtime, not permanent hosting.</p> : null}

          <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-100 pt-3">
            <Link href="/deploy?provider=github-codespaces#github-codespaces-title" className="inline-flex min-h-8 items-center gap-1.5 text-[10px] font-semibold text-slate-700 underline underline-offset-2">Open deployment workspace <ArrowUpRight size={11}/></Link>
            {agentUrl ? <Link href={"/console?agent=" + encodeURIComponent(agentUrl)} className="inline-flex min-h-8 items-center gap-1.5 text-[10px] font-semibold text-slate-700 underline underline-offset-2">Open Node Console <ExternalLink size={11}/></Link> : null}
          </div>
        </div>
        {expanded ? (
          <div className="border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5">
            <section aria-label="Deployment roadmap" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700">
                    <Activity size={17}/>
                  </span>
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-slate-950">Deployment roadmap</h4>
                    <p className="mt-0.5 text-[11px] leading-5 text-slate-500">The steps Evechain runs to bring this node online.</p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold tabular-nums text-slate-600">
                  {completedRoadmapCount} of {CODESPACES_ROADMAP.length} complete
                </span>
              </div>

              <ol className="mt-5">
                {CODESPACES_ROADMAP.map((step, index) => {
                  const complete = live || (activeRoadmapIndex >= 0 && index < activeRoadmapIndex);
                  const current = !live && index === activeRoadmapIndex;
                  const issue = current && (failed || blocked);
                  const attention = current && CODESPACES_ATTENTION_STAGES.has(deployment.stage || "");
                  const StepIcon = complete ? CheckCircle2 : issue ? (blocked ? AlertTriangle : XCircle) : attention ? AlertTriangle : current ? LoaderCircle : Circle;
                  const stateLabel = complete ? "Complete" : issue ? (blocked ? "Blocked" : "Failed") : attention ? "Review" : current ? (deployment.status === "queued" ? "Queued" : "In progress") : "Up next";
                  const stateTone = complete
                    ? "text-emerald-700"
                    : issue
                      ? blocked ? "text-amber-700" : "text-rose-700"
                      : attention ? "text-amber-700"
                        : current ? "text-blue-700" : "text-slate-400";
                  const markerTone = complete
                    ? "bg-emerald-50 text-emerald-700"
                    : issue
                      ? blocked ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"
                      : attention ? "bg-amber-50 text-amber-700"
                        : current ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-400";
                  const cardTone = complete
                    ? "border-emerald-100 bg-emerald-50/40"
                    : issue
                      ? blocked ? "border-amber-200 bg-amber-50/50" : "border-rose-200 bg-rose-50/50"
                      : attention ? "border-amber-200 bg-amber-50/50"
                        : current ? "border-blue-200 bg-blue-50/40 shadow-sm" : "border-slate-100 bg-slate-50/70";
                  return (
                    <li key={step.id} className="relative flex gap-3 pb-4 last:pb-0" aria-current={current ? "step" : undefined}>
                      <span className="relative flex w-6 shrink-0 justify-center">
                        {index < CODESPACES_ROADMAP.length - 1 ? (
                          <span className={"absolute bottom-0 top-6 w-px " + (complete ? "bg-emerald-200" : "bg-slate-200")}/>
                        ) : null}
                        <span className={"relative z-10 grid size-6 place-items-center rounded-full " + markerTone}>
                          <StepIcon size={14} className={current && !issue && !attention ? "animate-spin" : ""}/>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedRoadmapItem({ deploymentId: deployment.id, stepId: step.id })}
                        aria-label={"Ask Eve about " + step.label}
                        className={"min-w-0 flex-1 rounded-xl border px-3 py-2.5 text-left transition hover:border-blue-300 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 " + cardTone}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className={"text-xs font-semibold " + (complete ? "text-slate-900" : current ? "text-slate-950" : "text-slate-600")}>{step.label}</p>
                          <span className={"shrink-0 text-[9px] font-bold uppercase tracking-[.08em] " + stateTone}>{stateLabel}</span>
                        </div>
                        <p className="mt-1 text-[10px] leading-5 text-slate-500">{step.description}</p>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>

            <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Codespace</p><p className="mt-1 break-all text-[11px] font-medium text-slate-700">{deployment.codespaceName || "—"}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Current step</p><p className="mt-1 text-[11px] font-medium text-slate-700">{codespacesStageLabel(deployment.stage || "")}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Job ID</p><p className="mt-1 break-all text-[11px] font-medium text-slate-700">{deployment.id}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Last update</p><p className="mt-1 text-[11px] font-medium text-slate-700">{formatDate(deployment.updatedAt)}</p></div>
            </div>
            <div className="mt-4 border-t border-slate-200 pt-3">
              <div className="flex items-center gap-2"><Activity size={14} className="text-slate-500"/><h4 className="text-xs font-semibold text-slate-900">Latest agent update</h4></div>
              <p className="mt-2 text-[11px] leading-5 text-slate-700">{deployment.message || "No agent update yet."}</p>
            </div>
          </div>
        ) : null}
      </article>
    );
  }

  function renderTemporaryRuntimeDeploymentCard(deployment: Deployment) {
    const expanded = expandedDeployment === deployment.id;
    const failed = isFailed(deployment.status);
    const blocked = isBlocked(deployment.status);
    const live = deployment.status === "ready";
    const StatusIcon = statusIcon(deployment.status);
    const currentIndex = TEMPORARY_RUNTIME_STAGE_INDEX[deployment.stage || ""] ??
      (deployment.status === "queued" ? 0 : -1);
    const stepIndex = currentIndex;
    const providerName = deployment.provider === "daytona" ? "Daytona" : "Kaggle Compute";
    const resourceLabel = deployment.providerResourceId || deployment.plan || "Temporary runtime";
    const errorMessage = deployment.errorMessage || deployment.message || deployment.errorCode || "";

    return (
      <article key={deployment.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl border border-slate-100 bg-slate-50">
                <ProviderLogo id={deployment.provider} name={providerName} size={23}/>
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">{providerName} · Temporary runtime</span>
                  <span className={"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-bold " + statusClasses(deployment.status)}>
                    <StatusIcon size={11} className={isActive(deployment.status) ? "animate-spin" : ""}/>
                    {displayStatus(deployment.status)}
                  </span>
                </div>
                <h3 className="mt-1 break-all text-sm font-semibold text-slate-950">{resourceLabel}</h3>
                <p className="mt-1 break-all text-[10px] text-slate-500">Deployment {deployment.id} <span className="px-1">·</span> {timeAgo(deployment.updatedAt)}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExpandedDeployment(expanded ? null : deployment.id)}
              aria-expanded={expanded}
              className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              {expanded ? "Hide details" : "Details"} <ChevronDown size={13} className={expanded ? "rotate-180" : ""}/>
            </button>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between gap-3 text-[10px]">
              <span className="font-semibold text-slate-600">
                {live ? "Node process is ready" : failed ? "Deployment needs attention" : blocked ? "Waiting for trusted Beta configuration" : TEMPORARY_RUNTIME_STEPS[stepIndex]?.label || displayStatus(deployment.status)}
              </span>
              <span className="font-bold tabular-nums text-slate-700">{deployment.progress}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={"h-full rounded-full transition-[width] duration-500 " + (live ? "bg-emerald-500" : failed ? "bg-rose-500" : blocked ? "bg-amber-500" : "bg-blue-600")} style={{ width: Math.max(0, Math.min(100, deployment.progress)) + "%" }}/>
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-[9px] tabular-nums text-slate-400">
              <span>Created {formatDate(deployment.createdAt)}</span>
              <span>Updated {formatDate(deployment.updatedAt)}</span>
            </div>
          </div>

          {deployment.message ? <p className="mt-4 text-[11px] leading-5 text-slate-700">{deployment.message}</p> : null}
          {blocked ? <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[10px] leading-5 text-amber-900">Core can be built, but node activation remains blocked until the canonical Beta trust package is configured.</p> : null}
          {failed && errorMessage ? (
            <button
              type="button"
              onClick={() => setSelectedError({
                title: providerName + " deployment failed · " + deployment.id,
                message: [deployment.errorCode, errorMessage].filter(Boolean).join(": ") +
                  (deployment.diagnosticOutput ? "\n\nEvechain captured the Codespaces deployment output. Eve is analysing the terminal evidence below." : "\n\nNo terminal output was received from the Codespaces agent."),
                context: {
                  providerId: "github-codespaces",
                  deploymentId: deployment.id,
                  codespaceName: deployment.codespaceName || deployment.plan,
                  diagnosticStage: deployment.stage || "",
                  diagnosticSource: deployment.diagnosticSource || "",
                  diagnosticOutput: deployment.diagnosticOutput || ""
                }
              })}
              className="mt-3 flex min-h-10 w-full items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-left text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
            >
              <AlertTriangle size={14} className="shrink-0"/>
              <span className="min-w-0 flex-1">Ask Eve to diagnose this deployment failure</span>
              <Copy size={13} className="shrink-0"/>
            </button>
          ) : null}
        </div>

        {expanded ? (
          <div className="border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5">
            <section aria-label="Temporary node deployment roadmap" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-slate-950">Deployment roadmap</h4>
                  <p className="mt-1 text-[10px] leading-5 text-slate-500">Progress for this {providerName} runtime only. Other node deployments keep their own independent status.</p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[9px] font-semibold tabular-nums text-slate-600">
                  {(live ? TEMPORARY_RUNTIME_STEPS.length : Math.max(0, stepIndex))} of {TEMPORARY_RUNTIME_STEPS.length} complete
                </span>
              </div>
              <ol className="mt-4 space-y-3">
                {TEMPORARY_RUNTIME_STEPS.map((step, index) => {
                  const complete = live || (!failed && !blocked && currentIndex > index);
                  const current = !live && index === currentIndex;
                  const issue = current && (failed || blocked);
                  const StepIcon = complete ? CheckCircle2 : issue ? (blocked ? AlertTriangle : XCircle) : current ? LoaderCircle : Circle;
                  const state = complete ? "Complete" : issue ? (blocked ? "Blocked" : "Failed") : current ? (deployment.status === "queued" ? "Queued" : "In progress") : "Up next";
                  const tone = complete ? "text-emerald-700" : issue ? (blocked ? "text-amber-700" : "text-rose-700") : current ? "text-blue-700" : "text-slate-400";
                  return (
                    <li key={step.id} className="flex items-start gap-3">
                      <span className={"mt-0.5 " + tone}><StepIcon size={14} className={current && !issue ? "animate-spin" : ""}/></span>
                      <button
                        type="button"
                        onClick={() => setSelectedRoadmapItem({ deploymentId: deployment.id, stepId: step.id })}
                        aria-label={"Ask Eve about " + step.label}
                        className="min-w-0 flex-1 rounded-xl px-2 py-1 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] font-semibold text-slate-800">{step.label}</p>
                          <span className={"text-[9px] font-semibold uppercase tracking-[.08em] " + tone}>{state}</span>
                        </div>
                        <p className="mt-0.5 text-[10px] leading-5 text-slate-500">{step.description}</p>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
            <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Provider resource</p><p className="mt-1 break-all text-[10px] font-medium text-slate-700">{deployment.providerResourceId || "Not assigned"}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Deployment ID</p><p className="mt-1 break-all text-[10px] font-medium text-slate-700">{deployment.id}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Current stage</p><p className="mt-1 text-[10px] font-medium text-slate-700">{deployment.stage?.replaceAll("_", " ") || "—"}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Last update</p><p className="mt-1 text-[10px] font-medium text-slate-700">{formatDate(deployment.updatedAt)}</p></div>
            </div>
          </div>
        ) : null}
      </article>
    );
  }

  function renderDeploymentCard(deployment: Deployment) {
    if (deployment.deploymentType === "codespaces") return renderCodespacesDeploymentCard(deployment);
    if (deployment.deploymentType === "temporary_runtime") return renderTemporaryRuntimeDeploymentCard(deployment);
    const currentIndex = stageIndex(deployment.status);
    const failed = isFailed(deployment.status);
    const deleted = isDeleted(deployment.status);
    const live = deployment.status === "ready";
    const expanded = expandedDeployment === deployment.id;
    const StatusIcon = statusIcon(deployment.status);
    return (
      <article key={deployment.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><Server size={18}/></span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">{deployment.provider}</span>
                  <span className={"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-bold " + statusClasses(deployment.status)}>
                    <StatusIcon size={11} className={isActive(deployment.status) ? "animate-spin" : ""}/>
                    {displayStatus(deployment.status)}
                  </span>
                </div>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                  <h3 className="break-all text-sm font-semibold text-slate-950">{deployment.id}</h3>
                  <button type="button" onClick={() => void copyText(deployment.id, "id-" + deployment.id)} aria-label="Copy deployment ID" className="inline-flex min-h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                    <Copy size={11}/>{copiedValue === "id-" + deployment.id ? "Copied" : "Copy ID"}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{deployment.region || "Region not recorded"} <span className="px-1">·</span> {deployment.plan || "Machine plan not recorded"} <span className="px-1">·</span> {timeAgo(deployment.updatedAt)}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExpandedDeployment(expanded ? null : deployment.id)}
              aria-expanded={expanded}
              className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              {expanded ? "Hide details" : "Details"} <ChevronDown size={13} className={expanded ? "rotate-180" : ""}/>
            </button>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between gap-3 text-[10px]">
              <span className="font-semibold text-slate-600">{live ? "Node is synchronized" : failed ? "Deployment needs attention" : deleted ? "Resource removed" : displayStatus(deployment.status)}</span>
              <span className="font-bold tabular-nums text-slate-700">{deployment.progress}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={"h-full rounded-full transition-[width] duration-500 " + (live ? "bg-emerald-500" : failed ? "bg-rose-500" : deleted ? "bg-slate-400" : "bg-blue-600")} style={{ width: Math.max(0, Math.min(100, deployment.progress)) + "%" }}/>
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-[9px] tabular-nums text-slate-400">
              <span>Created {formatDate(deployment.createdAt)}</span>
              <span>Updated {formatDate(deployment.updatedAt)}</span>
            </div>
          </div>

          {live ? (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="flex items-center gap-2 text-xs font-semibold text-emerald-800"><CheckCircle2 size={15}/> This node is live</p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-[10px] text-emerald-900">
                {deployment.publicIpv4 ? <button type="button" onClick={() => void copyText(deployment.publicIpv4 || "", "ipv4-" + deployment.id)} className="inline-flex items-center gap-1 hover:underline">IPv4: {deployment.publicIpv4} <Copy size={10}/></button> : null}
                {deployment.publicIpv6 ? <button type="button" onClick={() => void copyText(deployment.publicIpv6 || "", "ipv6-" + deployment.id)} className="inline-flex items-center gap-1 hover:underline">IPv6: {deployment.publicIpv6} <Copy size={10}/></button> : null}
                {deployment.providerResourceId ? <button type="button" onClick={() => void copyText(deployment.providerResourceId || "", "resource-" + deployment.id)} className="inline-flex items-center gap-1 hover:underline">Provider resource ID <Copy size={10}/></button> : null}
              </div>
              {deployment.nodeAgentUrl ? <a href={deployment.nodeAgentUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-8 items-center gap-2 rounded-lg bg-emerald-700 px-3 text-[10px] font-semibold text-white hover:bg-emerald-800">Open node management <ExternalLink size={11}/></a> : null}
            </div>
          ) : null}

          {failed && (deployment.errorMessage || deployment.errorCode) ? (
            <button
              type="button"
              onClick={() => setSelectedError({
                title: "Deployment failed · " + deployment.id,
                message: [deployment.errorCode, deployment.errorMessage].filter(Boolean).join(": ")
              })}
              className="mt-4 flex min-h-10 w-full items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-left text-[11px] font-semibold text-rose-800 transition hover:bg-rose-100"
            >
              <AlertTriangle size={14} className="shrink-0"/>
              <span className="min-w-0 flex-1">View deployment error details</span>
              <Copy size={13} className="shrink-0"/>
            </button>
          ) : null}
        </div>

        {expanded ? (
          <div className="border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <section>
                <div className="flex items-center gap-2"><TerminalSquare size={15} className="text-slate-500"/><h4 className="text-xs font-semibold text-slate-900">Node setup pipeline</h4></div>
                <ol className="mt-4 space-y-3">
                  {NODE_STEPS.map((step, index) => {
                    const complete = live || (!failed && !deleted && currentIndex > index);
                    const current = !failed && !deleted && !live && currentIndex === index;
                    const Icon = complete ? CheckCircle2 : failed && currentIndex === index ? XCircle : current ? LoaderCircle : Circle;
                    return (
                      <li key={step.id} className="flex items-start gap-3">
                        <span className={"mt-0.5 " + (complete ? "text-emerald-600" : current ? "text-blue-700" : failed && currentIndex === index ? "text-rose-600" : "text-slate-300")}>
                          <Icon size={14} className={current ? "animate-spin" : ""}/>
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedRoadmapItem({ deploymentId: deployment.id, stepId: step.id })}
                          aria-label={"Ask Eve about " + step.label}
                          className="min-w-0 w-full flex-1 rounded-xl px-2 py-1 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <span className={"block text-[11px] font-semibold " + (complete || current ? "text-slate-900" : "text-slate-500")}>{step.label}</span>
                          <span className="mt-0.5 block text-[9px] font-medium uppercase tracking-[.08em] text-slate-400">{complete ? "Complete" : current ? "In progress" : failed && currentIndex === index ? "Failed" : "Waiting"}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
              <section>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2"><Activity size={15} className="text-slate-500"/><h4 className="text-xs font-semibold text-slate-900">Deployment activity</h4></div>
                  <span className="text-[9px] tabular-nums text-slate-400">{deployment.events.length} events</span>
                </div>
                {deployment.events.length ? (
                  <ol className="mt-4 space-y-3">
                    {deployment.events.slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((event, index) => (
                      <li key={deployment.id + "-event-" + index} className="flex gap-3">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-blue-500"/>
                        <div className="min-w-0">
                          <p className="text-[11px] leading-5 text-slate-700">{event.message}</p>
                          <p className="mt-0.5 text-[9px] tabular-nums text-slate-400">{formatDate(event.createdAt)} · {event.type.replaceAll("_", " ")}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white p-4 text-[11px] leading-5 text-slate-500">No deployment events have been recorded for this resource yet.</p>}
              </section>
            </div>
            <div className="mt-6 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2 xl:grid-cols-4">
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Provider resource</p><p className="mt-1 break-all text-[10px] font-medium text-slate-700">{deployment.providerResourceId || "Not assigned"}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">IPv4 address</p><p className="mt-1 break-all text-[10px] font-medium text-slate-700">{deployment.publicIpv4 || "Not assigned"}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Node Agent</p>{deployment.nodeAgentUrl ? <a className="mt-1 inline-flex items-center gap-1 break-all text-[10px] font-semibold text-blue-700" href={deployment.nodeAgentUrl} target="_blank" rel="noopener noreferrer">Open endpoint <ArrowUpRight size={10}/></a> : <p className="mt-1 text-[10px] text-slate-500">Not assigned</p>}</div>
              <div><p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Completed</p><p className="mt-1 text-[10px] font-medium text-slate-700">{formatDate(deployment.completedAt)}</p></div>
            </div>
          </div>
        ) : null}
      </article>
    );
  }

  function renderProviderCard(provider: ConnectedProvider) {
    const feedback = launchFeedback[provider.id];
    return (
      <article key={provider.id} id={"connected-provider-" + provider.id} className="scroll-mt-24 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-100 bg-slate-50"><ProviderLogo id={provider.id} name={provider.name} size={27}/></span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-950">
                  {provider.name}
                  <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-700"><CheckCircle2 size={11}/> Connected</span>
                  {provider.isNotebookRuntime ? <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-800">Temporary compute</span> : provider.isSandboxRuntime ? <span className="rounded-full bg-blue-50 px-2 py-1 text-[9px] font-semibold text-blue-800">{provider.id === "github-codespaces" ? "Codespaces · temporary" : "Sandbox compute"}</span> : null}
                </p>
                <p className="mt-1 truncate text-[11px] text-slate-500">{provider.accountLabel || "Provider account verified"}</p>
                <p className="mt-1 text-[9px] text-slate-400">Last verified {provider.verifiedAt ? formatDate(new Date(provider.verifiedAt).toISOString()) : "when connected"}</p>
              </div>
            </div>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[9px] font-semibold text-slate-600">{provider.catalogMode === "notebooks" ? "Notebook runtime" : provider.id === "github-codespaces" ? "GitHub Codespaces" : provider.catalogMode === "sandboxes" ? "Linux sandbox" : provider.catalogMode === "inventory" ? "Resource inventory" : "Machine catalogue"}</span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(feedback?.loading) || !provider.canRunNode}
              onClick={() => void runNodePreflight(provider)}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-3.5 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {feedback?.loading ? <LoaderCircle size={13} className="animate-spin"/> : <Server size={13}/>}
              {feedback?.loading
                ? "I'm checking this provider…"
                : provider.canRunNode
                  ? "Run a node on " + provider.name
                  : provider.isSandboxRuntime
                    ? "Not a VPS host"
                    : provider.isNotebookRuntime
                      ? "Temporary compute"
                      : "Provisioning unavailable"}
            </button>
            {!provider.canRunNode ? <Link href="/providers" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Browse VPS hosts <ArrowUpRight size={12}/></Link> : null}
            <Link href={provider.manageUrl || "/providers"} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Manage account <ArrowUpRight size={12}/></Link>
          </div>

          <p className="mt-4 rounded-xl bg-slate-50 px-3 py-3 text-[10px] leading-5 text-slate-600">Machine suitability is your decision. Small machines may fail to build or sync. Provider limits and charges remain your responsibility.</p>
          {provider.isNotebookRuntime ? (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-3 text-[10px] leading-5 text-amber-900">Temporary runtimes may stop unexpectedly, restrict networking or remove local storage. Persistent uptime is not guaranteed.</p>
          ) : provider.isSandboxRuntime && provider.id === "github-codespaces" ? (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-3 text-[10px] leading-5 text-amber-900">GitHub Codespaces are temporary development environments. GitHub enforces a 12-hour maximum lifetime and may stop idle sessions. Public port forwarding is not guaranteed inbound P2P connectivity.</p>
          ) : provider.isSandboxRuntime ? (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-3 text-[10px] leading-5 text-amber-900">Daytona sandboxes are for persistent development workloads, not public VPS hosting. They do not provide the VM lifecycle and inbound P2P networking required for an Evechain node. Connect a supported VPS host instead.</p>
          ) : null}
        </div>

        {feedback ? (
          <div className="border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-900">{feedback.loading ? "Contacting provider and checking launch path" : feedback.providerVerified ? "Provider verification passed" : "Preflight result"}</p>
              {feedback.providerVerified ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold text-emerald-800"><CheckCircle2 size={11}/> Account reachable</span> : null}
            </div>
            {feedback.runtimeWarning ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-5 text-amber-900">{feedback.runtimeWarning}</p> : null}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[10px] text-slate-500">
              {feedback.regionsAvailable !== undefined && feedback.regionsAvailable !== null ? <span>Regions returned: <strong className="text-slate-700">{feedback.regionsAvailable}</strong></span> : null}
              {feedback.machinePlansAvailable !== undefined && feedback.machinePlansAvailable !== null ? <span>Machine plans returned: <strong className="text-slate-700">{feedback.machinePlansAvailable}</strong></span> : null}
              {feedback.bestEffort ? <span>Best-effort compute check</span> : null}
            </div>
            {feedback.checks?.length ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {feedback.checks.map(check => (
                  <div key={check.id} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3">
                    {check.ready ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-700"/> : <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-700"/>}
                    <span className="min-w-0"><span className="block text-[10px] font-semibold text-slate-800">{check.label}</span><span className="mt-1 block text-[10px] leading-5 text-slate-500">{check.message}</span></span>
                  </div>
                ))}
              </div>
            ) : null}
            {feedback.blockers?.length ? <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3"><p className="text-[10px] font-bold uppercase tracking-[.1em] text-amber-900">Launch blockers</p><ul className="mt-2 space-y-1.5">{feedback.blockers.map((item, index) => <li key={index} className="flex gap-2 text-[10px] leading-5 text-amber-900"><span>•</span><span>{item}</span></li>)}</ul></div> : null}
            {feedback.noServerCreated ? <p className="mt-4 border-t border-slate-200 pt-3 text-[10px] leading-5 text-slate-500">Preflight only: no VM was created and no provider charges were incurred.</p> : null}
          </div>
        ) : null}
      </article>
    );
  }

  const selectedRoadmapDeployment = selectedRoadmapItem
    ? deployments.find(item => item.id === selectedRoadmapItem.deploymentId) || null
    : null;
  const selectedRoadmapSteps = selectedRoadmapDeployment ? roadmapStepsFor(selectedRoadmapDeployment) : [];
  const selectedRoadmapStep = selectedRoadmapSteps.find(step => step.id === selectedRoadmapItem?.stepId) || null;

  function renderRoadmapInsight() {
    if (!selectedRoadmapDeployment || !selectedRoadmapStep) {
      return <p className="text-xs leading-6 text-slate-600">This deployment is no longer in the loaded account history. Refresh the deployment list to retrieve its latest state.</p>;
    }

    const deployment = selectedRoadmapDeployment;
    const step = selectedRoadmapStep;
    const selectedIndex = selectedRoadmapSteps.findIndex(item => item.id === step.id);
    const currentIndex = roadmapIndexFor(deployment);
    const complete = deployment.status === "ready" || (currentIndex >= 0 && currentIndex > selectedIndex);
    const current = currentIndex === selectedIndex && isActive(deployment.status);
    const failed = isFailed(deployment.status);
    const blocked = isBlocked(deployment.status);
    const issue = (failed || blocked) && currentIndex === selectedIndex;
    const providerName = connectedProviders.find(item => item.id === deployment.provider)?.name ||
      (deployment.provider === "github-codespaces" ? "GitHub Codespaces" :
        deployment.provider === "daytona" ? "Daytona" :
          deployment.provider === "kaggle" ? "Kaggle Compute" :
            deployment.provider.replaceAll("-", " ").replace(/\b\w/g, letter => letter.toUpperCase()));
    const events = [...(deployment.events || [])].sort((left, right) =>
      new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
    );
    const latestEvent = events[0] || null;
    const latestReport = deployment.errorMessage || deployment.message || latestEvent?.message ||
      "The deployment service has not sent a status message yet.";
    const reportedTemporaryIndex = deployment.deploymentType === "temporary_runtime"
      ? TEMPORARY_RUNTIME_STAGE_INDEX[deployment.stage || ""]
      : undefined;
    const currentStage = deployment.deploymentType === "codespaces"
      ? (deployment.stage ? codespacesStageLabel(deployment.stage) : "No stage reported")
      : deployment.deploymentType === "temporary_runtime"
        ? (typeof reportedTemporaryIndex === "number"
            ? TEMPORARY_RUNTIME_STEPS[reportedTemporaryIndex]?.label || deployment.stage?.replaceAll("_", " ") || "Stage reported"
            : deployment.stage?.replaceAll("_", " ") || "No stage reported")
        : (currentIndex >= 0 && currentIndex < NODE_STEPS.length
            ? NODE_STEPS[currentIndex]?.label || deployment.status.replaceAll("_", " ")
            : deployment.status === "failed" || deployment.status === "cleanup_required" || deployment.status === "deleted"
              ? "No stage reported"
              : displayStatus(deployment.status));
    const matchingEvents = events.filter(event => {
      if (deployment.deploymentType === "codespaces") return Boolean(step.stages?.includes(event.type));
      if (deployment.deploymentType === "temporary_runtime") {
        return TEMPORARY_RUNTIME_STAGE_INDEX[event.type] === selectedIndex;
      }
      return event.type === step.id;
    });
    const freshCodespacesOutput = deployment.deploymentType === "codespaces" &&
      current &&
      Boolean(deployment.diagnosticOutput) &&
      Number(deployment.diagnosticUpdatedAt || 0) >= Number(deployment.stageStartedAt || 0);
    const stepState = issue
      ? (blocked ? "Blocked by the deployment service" : "Deployment reported a failure")
      : complete
        ? (deployment.status === "ready" ? "Deployment service reports ready" : "Passed — a later stage has been reported")
        : current
          ? (deployment.status === "queued" ? "Queued" : "Current reported stage")
          : currentIndex >= 0 && selectedIndex > currentIndex
            ? "Not started — the current report is earlier"
            : "No step-level status has been reported";
    const updateTime = deployment.updatedAt ? formatDate(deployment.updatedAt) : "Not reported";
    const eventSource = deployment.deploymentType === "codespaces"
      ? "GitHub Codespaces agent"
      : deployment.deploymentType === "temporary_runtime"
        ? "Temporary runtime callback"
        : "Cloud bootstrap callback and provider lifecycle";
    const refreshDescription = "Eve refreshes this deployment's account-owned telemetry every 5 seconds while this panel is open.";
    const stepReport = matchingEvents[0] || null;
    const eveNarration = issue
      ? `The deployment service has reported ${blocked ? "a blocker" : "a failure"} at this step. ${latestReport}`
      : current && deployment.status === "queued"
        ? "I'm waiting for the connected deployment agent to claim this request. No build or installation activity has been confirmed yet."
        : current
          ? `I'm monitoring ${currentStage.toLowerCase()} now. The latest report from ${eventSource} says: ${latestReport}`
          : complete
            ? stepReport
              ? `I found a recorded update for this step: ${stepReport.message}`
              : "The deployment has moved beyond this step, but no separate event was recorded for it. I can confirm the later reported stage, not reconstruct unrecorded work."
            : currentIndex >= 0
              ? `This step has not been reported as started. The latest confirmed stage is ${currentStage}. I'm following that live report rather than marking this step as active.`
              : `I don't have a confirmed activity report for this step yet. The deployment service currently reports: ${displayStatus(deployment.status)}. ${latestReport}`;
    const liveConnectionLabel = liveSyncState === "live"
      ? "LIVE CONNECTION"
      : liveSyncState === "connecting"
        ? "CONNECTING"
        : "RECONNECTING";

    return (
      <div className="mx-auto grid w-full max-w-[820px] gap-4">
        <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-4 text-white shadow-sm sm:p-5" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 text-white"><Bot size={19}/></span>
              <div className="min-w-0">
                <p className="text-[9px] font-extrabold uppercase tracking-[.17em] text-slate-400">Eve Intelligence</p>
                <p className="mt-1 text-xs font-semibold text-white">{isActive(deployment.status) ? "I'm monitoring this deployment" : issue ? "I've detected a deployment issue" : "I'm reviewing the deployment result"}</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[9px] font-bold tracking-wide text-slate-200">
              <span className={"size-1.5 rounded-full " + (liveSyncState === "live" ? "animate-pulse bg-emerald-400" : liveSyncState === "connecting" ? "animate-pulse bg-amber-300" : "bg-amber-400")}/>
              {liveConnectionLabel}
            </span>
          </div>
          <p className="mt-4 text-[12px] leading-6 text-slate-100">{eveNarration}</p>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[9px] text-slate-400">
            <span>{liveCheckedAt ? "Last checked " + formatTime(liveCheckedAt) : "Connecting to the deployment status feed…"}</span>
            <span>Live refresh · every 5 seconds</span>
          </div>
          {liveSyncState === "reconnecting" ? <p className="mt-3 text-[10px] leading-5 text-amber-200">The live status request did not complete. I'm keeping the last confirmed report visible and will retry automatically.</p> : null}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[9px] font-extrabold uppercase tracking-[.16em] text-slate-500">{providerName} · {deployment.id.slice(0, 12)}</span>
            <span className={"rounded-full border px-2.5 py-1 text-[9px] font-bold " + (issue ? "border-rose-200 bg-rose-50 text-rose-800" : complete ? "border-emerald-200 bg-emerald-50 text-emerald-800" : current ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-200 bg-slate-50 text-slate-600")}>{stepState}</span>
          </div>
          <h3 className="mt-3 text-base font-semibold tracking-tight text-slate-950 dark:text-white">{step.label}</h3>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">{step.description}</p>
          <p className="mt-3 text-[9px] leading-5 text-slate-400">This is the planned purpose of the step, not a live activity claim. Live details below come from deployment reports.</p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-500">Latest deployment telemetry</h3>
            <span className="text-[9px] tabular-nums text-slate-400">{updateTime}</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
              <p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Reported stage</p>
              <p className="mt-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100">{currentStage}</p>
              <p className="mt-1 text-[9px] text-slate-500">{deployment.stage || deployment.status}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
              <p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Deployment status</p>
              <p className="mt-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100">{displayStatus(deployment.status)}</p>
              <p className="mt-1 text-[9px] text-slate-500">{refreshDescription}</p>
            </div>
          </div>
          <div className="mt-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">Latest report from {eventSource}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-6 text-slate-700 dark:text-slate-200">{latestReport}</p>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-500">Reports for this roadmap step</h3>
            <span className="text-[9px] tabular-nums text-slate-400">{matchingEvents.length} recorded</span>
          </div>
          {matchingEvents.length ? (
            <ol className="mt-3 space-y-3">
              {matchingEvents.map((event, index) => (
                <li key={event.type + "-" + event.createdAt + "-" + index} className="flex gap-3">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-blue-500"/>
                  <div className="min-w-0">
                    <p className="whitespace-pre-wrap break-words text-[11px] leading-5 text-slate-700 dark:text-slate-200">{event.message}</p>
                    <p className="mt-1 text-[9px] text-slate-400">{event.type.replaceAll("_", " ")} · {formatDate(event.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-[11px] leading-5 text-slate-500 dark:bg-slate-950">No separate event has been recorded for this exact roadmap step. Eve will not infer progress from the step description.</p>
          )}
        </section>

        {freshCodespacesOutput ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-500">Recent process output · sanitized</h3>
              <span className="text-[9px] text-slate-400">{deployment.diagnosticSource || "Codespaces process"} · {deployment.diagnosticUpdatedAt ? formatDate(new Date(deployment.diagnosticUpdatedAt).toISOString()) : "just received"}</span>
            </div>
            <pre className="mt-3 max-h-[32dvh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 font-mono text-[10px] leading-5 text-slate-200">{deployment.diagnosticOutput}</pre>
            <p className="mt-2 text-[9px] leading-5 text-slate-400">The agent sends a recent tail of captured stdout/stderr with its authenticated heartbeat. It may include output from earlier steps in this same attempt. Secrets are redacted before storage.</p>
          </section>
        ) : null}

        <p className="text-[9px] leading-5 text-slate-400">Eve's narration is derived from the latest authenticated deployment report. Process output is shown only when the deployment agent has supplied it; the interface does not simulate commands, progress or completed work.</p>
      </div>
    );
  }

  const roadmapInsightTitle = selectedRoadmapStep
    ? "Eve · " + selectedRoadmapStep.label
    : "Eve · Deployment telemetry";

  return (
    <>
      <OperationOverlay
        status={overlayStatus}
        title={overlayTitle}
        message={overlayMessage}
        insightKind={selectedError ? "error" : undefined}
        insightContext={selectedError?.context}
        actionLabel={!selectedError && !failedPreflight && (error || historyError) ? "Retry" : undefined}
        onAction={() => void loadData(true)}
        onDismiss={() => setSelectedError(null)}
      />
      <OperationOverlay
        status={selectedRoadmapItem ? "insight" : null}
        title={roadmapInsightTitle}
        message={liveSyncState === "live" ? "I'm connected to the deployment feed and checking for new reports." : liveSyncState === "connecting" ? "I'm connecting to the deployment status feed." : "The live feed is reconnecting; the last confirmed report remains visible."}
        variant="intelligence"
        content={renderRoadmapInsight()}
        onDismiss={() => setSelectedRoadmapItem(null)}
      />
      <main id="main-content" className="mx-auto w-full max-w-[1580px] px-4 pb-16 pt-7 sm:px-7 lg:px-10 lg:pt-10">
        <header className="mb-6 flex items-center justify-between gap-3 border-b border-slate-200 pb-5">
          <h1 className="font-display text-2xl font-semibold tracking-[-.04em] text-slate-950 sm:text-3xl">Deployments</h1>
          <span className="inline-flex items-center gap-1.5 text-[10px] font-medium tabular-nums text-slate-400">
            {loading ? <><LoaderCircle size={11} className="animate-spin"/> Loading records</> : deployments.length + " records"}
          </span>
        </header>

        <nav aria-label="Deployment workspace sections" className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-200">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} aria-current={selected ? "page" : undefined} className={"inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-[11px] font-semibold transition " + (selected ? "border-blue-700 text-blue-700" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800")}>
                <Icon size={14}/>{tab.label}
                {tab.count !== undefined ? <span className={"rounded-full px-1.5 py-0.5 text-[9px] tabular-nums " + (selected ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500")}>{tab.count}</span> : null}
              </button>
            );
          })}
          <span className="ml-auto hidden shrink-0 items-center gap-2 pb-2 text-[9px] text-slate-400 sm:inline-flex">
            <span className={"size-1.5 rounded-full " + (autoRefresh ? "bg-emerald-500" : "bg-slate-300")}/>
            {autoRefresh ? "Auto-refresh on" : "Auto-refresh paused"}
          </span>
        </nav>

        {activeTab === "overview" ? (
          <div className="space-y-7">
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard label="Deployments in view" value={counts.total} detail="Latest account-owned records" icon={Layers3}/>
              <StatCard label="In progress" value={counts.active} detail="Pipeline states not yet terminal" icon={Activity} tone="blue"/>
              <StatCard label="Live nodes" value={counts.live} detail="Passed node readiness" icon={Signal} tone="green"/>
              <StatCard label="Needs attention" value={counts.failed} detail="Failed or cleanup required" icon={AlertTriangle} tone="rose"/>
              <StatCard label="Connected providers" value={connectedProviders.length} detail="Saved to this workspace" icon={Cloud} tone="slate"/>
            </section>

            <section className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,.8fr)]">
              <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2"><BarChart3 size={16} className="text-slate-500"/><h2 className="text-sm font-semibold text-slate-950">Deployment activity</h2></div>
                    <p className="mt-1 text-[10px] text-slate-500">New deployment records created over the last seven days</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[9px] font-semibold text-slate-600">{sevenDayActivity.reduce((sum, day) => sum + day.count, 0)} this week</span>
                </div>
                <div className="mt-6 flex h-36 items-end gap-2 sm:gap-4">
                  {sevenDayActivity.map(day => (
                    <div key={day.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
                      <span className="text-[9px] font-semibold tabular-nums text-slate-500">{day.count || ""}</span>
                      <div className="flex h-24 w-full items-end overflow-hidden rounded-t-lg bg-slate-100">
                        <div className="w-full rounded-t-lg bg-blue-600 transition-[height] duration-500" style={{ height: ((day.count / maxActivity) * 100) + "%" }}/>
                      </div>
                      <span className="text-[9px] text-slate-400">{day.label}</span>
                    </div>
                  ))}
                </div>
              </article>

              <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2"><ShieldCheck size={16} className="text-slate-500"/><h2 className="text-sm font-semibold text-slate-950">Infrastructure readiness</h2></div>
                  <span className={"rounded-full px-2.5 py-1 text-[9px] font-bold " + (readiness?.provisioningEnabled ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>{readiness?.provisioningEnabled ? "Provisioning enabled" : "Provisioning gated"}</span>
                </div>
                <div className="mt-2 divide-y divide-slate-100">
                  {readinessChecks.map(check => <ReadinessRow key={check.label} {...check} pending={!readiness}/>)}
                </div>
                {readiness?.reason ? <p className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-[10px] leading-5 text-slate-600">{readiness.reason}</p> : null}
                <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <span className="text-[9px] text-slate-400">Last checked {updatedAt ? formatTime(updatedAt) : "—"}</span>
                  <button type="button" onClick={() => void loadData(true)} className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700"><RefreshCw size={11}/> Check again</button>
                </div>
              </article>
            </section>

            <section className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(300px,.75fr)]">
              <article className="min-w-0">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="text-sm font-semibold text-slate-950">Recent deployments</h2><p className="mt-1 text-[10px] text-slate-500">Every active deployment, plus the four most recent finished jobs</p></div>
                  <button type="button" onClick={() => setActiveTab("deployments")} className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700">Open deployment workbench <ArrowRight size={12}/></button>
                </div>
                {deployments.length ? <div className="space-y-3">{overviewDeploymentItems.map(renderDeploymentCard)}</div> : (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center">
                    <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500"><Server size={19}/></span>
                    <h3 className="mt-3 text-sm font-semibold text-slate-900">No deployment jobs yet</h3>
                    <p className="mx-auto mt-1 max-w-lg text-[11px] leading-5 text-slate-500">Your VPS deployments and Codespaces node requests will appear here as soon as Evechain records them.</p>
                    <Link href="/providers" className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white">Explore providers <ArrowRight size={12}/></Link>
                  </div>
                )}
              </article>

              <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <div><div className="flex items-center gap-2"><Cloud size={15} className="text-slate-500"/><h2 className="text-sm font-semibold text-slate-950">Connected infrastructure</h2></div><p className="mt-1 text-[10px] text-slate-500">Provider accounts available for preflight</p></div>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-600">{connectedProviders.length}</span>
                </div>
                {connectedProviders.length ? (
                  <div className="mt-3 divide-y divide-slate-100">
                    {connectedProviders.slice(0, 5).map(provider => (
                      <div key={provider.id} className="flex items-center gap-3 py-3">
                        <ProviderLogo id={provider.id} name={provider.name} size={22}/>
                        <div className="min-w-0 flex-1"><p className="truncate text-[11px] font-semibold text-slate-800">{provider.name}</p><p className="truncate text-[9px] text-slate-400">{provider.accountLabel || "Account verified"}</p></div>
                        <button type="button" onClick={() => { setActiveTab("providers"); }} className="inline-flex items-center gap-1 text-[9px] font-semibold text-blue-700">Open <ChevronRight size={11}/></button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-4">
                    <p className="text-[11px] font-semibold text-slate-800">No provider accounts connected</p>
                    <p className="mt-1 text-[10px] leading-5 text-slate-500">Connect a compute provider to inspect its live account and machine catalogue.</p>
                    <Link href="/providers" className="mt-3 inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700">Connect provider <ArrowRight size={11}/></Link>
                  </div>
                )}
                <button type="button" onClick={() => setActiveTab("providers")} className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 text-[10px] font-semibold text-slate-600 hover:bg-slate-50">Manage provider connections <ArrowRight size={12}/></button>
              </article>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <div className="flex items-center gap-2 text-[10px] text-slate-500"><Radio size={13}/><span>Operations data is scoped to your signed-in Evechain account.</span></div>
              <button type="button" onClick={() => setAutoRefresh(value => !value)} className={"inline-flex min-h-8 items-center gap-2 rounded-lg px-3 text-[10px] font-semibold " + (autoRefresh ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600")}>
                <span className={"size-1.5 rounded-full " + (autoRefresh ? "bg-emerald-500" : "bg-slate-400")}/>{autoRefresh ? "Pause auto-refresh" : "Resume auto-refresh"}
              </button>
            </div>
          </div>
        ) : null}

        {activeTab === "deployments" ? (
          <section>
            <div className="mb-5 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <div><h2 className="text-lg font-semibold tracking-tight text-slate-950">Deployment workbench</h2><p className="mt-1 text-[11px] text-slate-500">Search, filter and inspect VPS deployments and Codespaces node jobs.</p></div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={!deployments.length} onClick={() => exportDeployments(filteredDeployments)} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><Download size={12}/> Export CSV</button>
                <button type="button" onClick={() => void loadData(true)} disabled={refreshing} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={12} className={refreshing ? "animate-spin" : ""}/> Refresh records</button>
              </div>
            </div>

            <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_170px_180px_180px]">
              <label className="relative block">
                <span className="sr-only">Search deployments</span>
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
                <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search ID, provider, Codespace, region, IP…" className="min-h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-[11px] text-slate-800 placeholder:text-slate-400"/>
              </label>
              <label className="relative block">
                <span className="sr-only">Filter by status</span>
                <Filter size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
                <select value={statusFilter} onChange={event => setStatusFilter(event.target.value as StatusFilter)} className="min-h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-[11px] text-slate-700">
                  <option value="all">All statuses</option><option value="active">In progress</option><option value="ready">Live</option><option value="failed">Needs attention</option><option value="deleted">Deleted</option>
                </select>
                <ChevronDown size={12} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"/>
              </label>
              <label className="relative block">
                <span className="sr-only">Filter by provider</span>
                <Cloud size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
                <select value={providerFilter} onChange={event => setProviderFilter(event.target.value)} className="min-h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-[11px] text-slate-700">
                  <option value="all">All providers</option>{Array.from(new Set(deployments.map(row => row.provider))).map(provider => <option key={provider} value={provider}>{provider}</option>)}
                </select>
                <ChevronDown size={12} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"/>
              </label>
              <label className="relative block">
                <span className="sr-only">Sort deployments</span>
                <ArrowDownUp size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
                <select value={sortMode} onChange={event => setSortMode(event.target.value as SortMode)} className="min-h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-[11px] text-slate-700">
                  <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="progress">Highest progress</option>
                </select>
                <ChevronDown size={12} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"/>
              </label>
            </div>

            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(["all", "active", "ready", "failed", "deleted"] as StatusFilter[]).map(filter => {
                  const active = statusFilter === filter;
                  const label = filter === "all" ? "All" : filter === "active" ? "In progress" : filter === "ready" ? "Live" : filter === "failed" ? "Attention" : "Deleted";
                  return <button key={filter} type="button" onClick={() => setStatusFilter(filter)} className={"rounded-lg px-2.5 py-1.5 text-[9px] font-semibold " + (active ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>{label}</button>;
                })}
              </div>
              <p className="text-[10px] tabular-nums text-slate-400">Showing {filteredDeployments.length} of {deployments.length} loaded records</p>
            </div>

            {filteredDeployments.length ? <div className="space-y-3">{filteredDeployments.map(renderDeploymentCard)}</div> : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500"><ListFilter size={18}/></span>
                <h3 className="mt-3 text-sm font-semibold text-slate-900">{deployments.length ? "No matching deployments" : "No deployments to show"}</h3>
                <p className="mx-auto mt-1 max-w-lg text-[11px] leading-5 text-slate-500">{deployments.length ? "Try changing the search text or clearing one of the filters." : "Your deployment records will appear here when the deployment controller creates them."}</p>
                {deployments.length ? <button type="button" onClick={() => { setSearch(""); setStatusFilter("all"); setProviderFilter("all"); }} className="mt-4 text-[10px] font-semibold text-blue-700">Clear all filters</button> : <Link href="/providers" className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg bg-slate-950 px-3 text-[10px] font-semibold text-white">Connect a provider <ArrowRight size={12}/></Link>}
              </div>
            )}
          </section>
        ) : null}

        {activeTab === "activity" ? (
          <section>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-lg font-semibold tracking-tight text-slate-950">Operations activity</h2><p className="mt-1 text-[11px] text-slate-500">A chronological view of events recorded by deployment services.</p></div>
              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-semibold text-slate-600">{activity.length} recorded events</span>
            </div>
            {activity.length ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
                <ol className="space-y-0">
                  {activity.map((event, index) => (
                    <li key={event.deploymentId + "-" + event.createdAt + "-" + index} className="relative flex gap-3 pb-5 last:pb-0">
                      {index !== activity.length - 1 ? <span className="absolute left-[7px] top-5 h-full w-px bg-slate-200"/> : null}
                      <span className="relative mt-1 grid size-4 shrink-0 place-items-center rounded-full border border-blue-200 bg-blue-50"><span className="size-1.5 rounded-full bg-blue-600"/></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] font-semibold text-slate-900">{event.provider} <span className="font-normal text-slate-400">· {event.type.replaceAll("_", " ")}</span></p>
                          <time className="text-[9px] tabular-nums text-slate-400">{formatDate(event.createdAt)}</time>
                        </div>
                        <p className="mt-1 text-[11px] leading-5 text-slate-600">{event.message}</p>
                        <button type="button" onClick={() => { setExpandedDeployment(event.deploymentId); setActiveTab("deployments"); }} className="mt-2 inline-flex items-center gap-1 text-[9px] font-semibold text-blue-700">View deployment <ArrowUpRight size={10}/></button>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500"><Activity size={18}/></span>
                <h3 className="mt-3 text-sm font-semibold text-slate-900">No activity recorded</h3>
                <p className="mx-auto mt-1 max-w-lg text-[11px] leading-5 text-slate-500">Provider preflight results are shown on the provider cards. Deployment events appear here when a node deployment records them.</p>
                <button type="button" onClick={() => setActiveTab("providers")} className="mt-4 inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700">Go to connected providers <ArrowRight size={11}/></button>
              </div>
            )}
          </section>
        ) : null}

        {activeTab === "providers" ? (
          <section>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-lg font-semibold tracking-tight text-slate-950">Provider launch console</h2><p className="mt-1 text-[11px] text-slate-500">Contact each connected account, verify its authorization and inspect the node launch blockers.</p></div>
              <Link href="/providers" className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">Provider directory <ArrowUpRight size={12}/></Link>
            </div>
            {connectedProviders.length ? (
              <div className="grid items-start gap-4 xl:grid-cols-2">{connectedProviders.map(renderProviderCard)}</div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500"><Cloud size={18}/></span>
                <h3 className="mt-3 text-sm font-semibold text-slate-900">Connect your first provider</h3>
                <p className="mx-auto mt-1 max-w-lg text-[11px] leading-5 text-slate-500">Connected providers become available here with an account label, verification timestamp and a one-click Run a node preflight action.</p>
                <Link href="/providers" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-950 px-4 text-[10px] font-semibold text-white">Explore providers <ArrowRight size={12}/></Link>
              </div>
            )}
          </section>
        ) : null}

        <footer className="mt-8 flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[9px] text-slate-400">
            <span className="inline-flex items-center gap-1.5"><Database size={11}/> Account-scoped records</span>
            <span className="inline-flex items-center gap-1.5"><Wifi size={11}/> Periodic readiness checks</span>
            <span className="inline-flex items-center gap-1.5"><HardDrive size={11}/> Provider-backed infrastructure</span>
            <span className="inline-flex items-center gap-1.5"><ShieldCheck size={11}/> Fail-closed provisioning</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[9px] tabular-nums text-slate-400">Updated {updatedAt ? formatDate(updatedAt) : "when loaded"}</span>
            <button type="button" onClick={() => setAutoRefresh(value => !value)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[9px] font-semibold text-slate-600 hover:bg-slate-50">
              <span className={"size-1.5 rounded-full " + (autoRefresh ? "bg-emerald-500" : "bg-slate-400")}/>{autoRefresh ? "Auto-refresh on" : "Auto-refresh off"}
            </button>
          </div>
        </footer>
      </main>
    </>
  );
}
