"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle, ArrowRight, Boxes, CheckCircle2, Circle, Cloud, Database,
  LockKeyhole, LoaderCircle, Server, ShieldCheck, XCircle
} from "lucide-react";
import LiveIndicator from "./live-indicator";
import EvechainLoader from "./evechain-loader";
import ProviderLogo from "./provider-logo";

type Readiness = {
  databaseReady?: boolean;
  betaBootstrapReady?: boolean;
  provisioningEnabled?: boolean;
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
  events: DeploymentEvent[];
};

type ConnectedProvider = {
  id: string;
  name: string;
  catalogMode: "plans" | "inventory" | "notebooks";
  accountLabel?: string | null;
  connectedAt?: number;
  verifiedAt?: number;
  serverProvisioning: boolean;
  canRunNode: boolean;
  isNotebookRuntime: boolean;
  manageUrl: string;
};

type PreflightCheck = { id: string; label: string; ready: boolean; message: string };
type LaunchFeedback = {
  loading?: boolean;
  providerVerified?: boolean;
  bestEffort?: boolean;
  runtimeWarning?: string | null;
  regionsAvailable?: number | null;
  machinePlansAvailable?: number | null;
  error?: string;
  checks?: PreflightCheck[];
  noServerCreated?: boolean;
  chargesIncurred?: boolean;
};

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

const STAGE_INDEX = new Map<string, number>(NODE_STEPS.map((step, index): [string, number] => [step.id, index]));

function stageIndex(status: string) {
  if (status === "ready") return NODE_STEPS.length;
  return STAGE_INDEX.get(status) ?? -1;
}

function displayStatus(status: string) {
  if (status === "ready") return "Node is live";
  if (status === "failed") return "Deployment failed";
  if (status === "cleanup_required") return "Cleanup required";
  if (status === "deleted") return "Server deleted";
  return status.replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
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

  useEffect(() => {
    let active = true;
    let requestRunning = false;

    const load = async () => {
      if (requestRunning) return;
      requestRunning = true;
      try {
        const [capsResponse, historyResponse] = await Promise.all([
          fetch("/api/deployment/capabilities", { cache: "no-store" }),
          fetch("/api/deployments?limit=20", { cache: "no-store" })
        ]);
        const caps = await capsResponse.json().catch(() => ({}));
        const history = await historyResponse.json().catch(() => ({}));
        if (!active) return;

        if (capsResponse.ok) {
          setReadiness(caps);
          setError("");
        } else {
          setError(caps.reason || caps.error || "Deployment readiness is unavailable.");
        }

        if (historyResponse.ok) {
          setDeployments(Array.isArray(history.deployments) ? history.deployments : []);
          setConnectedProviders(Array.isArray(history.connectedProviders) ? history.connectedProviders : []);
          setHistoryError("");
        } else {
          setHistoryError(history.error || "Your deployment history could not be loaded.");
        }
        setUpdatedAt(new Date().toLocaleTimeString());
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Deployment information is unavailable.");
      } finally {
        requestRunning = false;
        if (active) setLoading(false);
      }
    };

    void load();
    const poll = window.setInterval(() => { void load(); }, 12000);
    const source = new EventSource("/api/live");
    source.addEventListener("readiness", event => {
      try {
        if (!active) return;
        setReadiness(JSON.parse(event.data));
        setUpdatedAt(new Date().toLocaleTimeString());
        setError("");
      } catch {}
    });
    source.onerror = () => {
      if (active && !readiness) setError("The live readiness stream is reconnecting.");
    };
    const onConnectionsChanged = () => { void load(); };
    window.addEventListener("evechain-provider-connections-changed", onConnectionsChanged);
    return () => {
      active = false;
      window.clearInterval(poll);
      source.close();
      window.removeEventListener("evechain-provider-connections-changed", onConnectionsChanged);
    };
  }, []);

  async function runNodePreflight(provider: ConnectedProvider) {
    setLaunchFeedback(current => ({
      ...current,
      [provider.id]: { loading: true, error: "Contacting " + provider.name + " and checking node launch requirements…" }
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
          regionsAvailable: data.regionsAvailable ?? null,
          machinePlansAvailable: data.machinePlansAvailable ?? null,
          checks: Array.isArray(data.checks) ? data.checks : [],
          error: data.error || (response.ok ? "Preflight completed." : "The provider deployment is not ready."),
          noServerCreated: data.noServerCreated !== false,
          chargesIncurred: data.chargesIncurred === true
        }
      }));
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
  }, [connectedProviders]);

  const stages = [
    { label: "Provider account inspection", description: "Check a supported cloud account and retrieve live regions and machine catalogue details.", value: "Available", state: "ready", icon: Cloud },
    { label: "Deployment database", description: "The account and deployment service database must be available.", value: readiness ? (readiness.databaseReady ? "Connected" : "Not ready") : "Checking", state: readiness?.databaseReady ? "ready" : "pending", icon: Database },
    { label: "Shared Beta network bootstrap", description: "Canonical network identity and bootstrap data must be published and verified.", value: readiness ? (readiness.betaBootstrapReady ? "Configured" : "Awaiting launch package") : "Checking", state: readiness?.betaBootstrapReady ? "ready" : "pending", icon: ShieldCheck },
    { label: "VM creation and configuration", description: "Provider create, status, delete and automatic bootstrap operations must pass real acceptance tests.", value: readiness ? (readiness.provisioningEnabled ? "Enabled" : "Safely gated") : "Checking", state: readiness?.provisioningEnabled ? "ready" : "blocked", icon: Server }
  ];

  return (
    <>
      {loading ? <EvechainLoader fullScreen label="Checking deployment readiness…"/> : null}
      <main id="main-content" className="mx-auto w-full max-w-[1500px] px-4 pb-16 pt-8 sm:px-7 lg:px-10 lg:pt-11">
        <header className="mb-8 flex flex-col justify-between gap-5 border-b border-slate-200 pb-7 sm:flex-row sm:items-end">
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Infrastructure lifecycle</p>
            <h1 className="font-display text-3xl font-semibold tracking-[-.045em] text-slate-950 sm:text-4xl">Deployments</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Your connected infrastructure, real node installations, deployment events and live node management in one place.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3"><LiveIndicator/><Link href="/providers" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800">Connect another provider <ArrowRight size={14}/></Link></div>
        </header>

        <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-base font-semibold text-slate-950">Deployment readiness</h2><p className="mt-1 text-xs text-slate-500">Prerequisites checked against the actual service configuration</p></div>
              <span className="text-[10px] tabular-nums text-slate-400">Updated {updatedAt || "when connected"}</span>
            </div>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {stages.map(({ label, description, value, state, icon: Icon }) => <article key={label} className="grid gap-3 py-5 sm:grid-cols-[36px_minmax(0,1fr)_auto] sm:items-center">
                <span className="grid size-9 place-items-center rounded-xl bg-slate-100 text-slate-600"><Icon size={17}/></span>
                <div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{label}</p><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">{description}</p></div>
                <span className={"inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-semibold " + (state === "ready" ? "bg-emerald-50 text-emerald-700" : state === "blocked" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-500")}><span className="size-1.5 rounded-full bg-current"/>{value}</span>
              </article>)}
            </div>
            {error ? <p role="alert" className="mt-4 text-xs leading-5 text-rose-700">{error}</p> : null}
            {readiness?.reason ? <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-6 text-slate-600">{readiness.reason}</p> : null}

            <section className="mt-10 border-t border-slate-200 pt-7" id="connected-infrastructure">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">Connected infrastructure</h2>
                  <p className="mt-1 text-xs text-slate-500">Provider accounts saved to this Evechain workspace</p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-semibold tabular-nums text-slate-600">{connectedProviders.length} connected</span>
              </div>

              {connectedProviders.length === 0 ? (
                <div className="mt-4 flex flex-col items-start gap-3 border-y border-dashed border-slate-200 py-7 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs leading-5 text-slate-500">No provider accounts are connected to this workspace yet. Verified accounts will appear here automatically.</p>
                  <Link href="/providers" className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Connect a provider <ArrowRight size={14}/></Link>
                </div>
              ) : (
                <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
                  {connectedProviders.map(provider => {
                    const feedback = launchFeedback[provider.id];
                    return (
                      <article key={provider.id} id={"connected-provider-" + provider.id} className="py-5 scroll-mt-24">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex min-w-0 items-center gap-3">
                            <ProviderLogo id={provider.id} name={provider.name} size={26}/>
                            <div className="min-w-0">
                              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-950">
                                {provider.name}
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700"><CheckCircle2 size={12}/> Connected</span>
                                {provider.isNotebookRuntime ? <span className="text-[10px] font-medium text-slate-500">Temporary compute</span> : null}
                              </p>
                              <p className="mt-1 truncate text-xs text-slate-500">{provider.accountLabel || "Provider account verified"}</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href={provider.manageUrl} className="inline-flex min-h-9 items-center px-2 text-xs font-semibold text-slate-600 hover:text-slate-950">Manage account</Link>
                            <button
                              type="button"
                              disabled={Boolean(feedback?.loading)}
                              onClick={() => runNodePreflight(provider)}
                              className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"
                            >
                              {feedback?.loading ? <LoaderCircle size={13} className="animate-spin"/> : <Server size={13}/>}
                              {feedback?.loading ? "Contacting provider…" : "Run a node on " + provider.name}
                            </button>
                          </div>
                        </div>

                        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-3 text-[11px] leading-5 text-slate-600">Machine suitability is your decision. Evechain does not reject a provider because of CPU or memory size; an undersized machine may fail to compile, fall behind sync or stop under load. You are responsible for provider usage, terms and charges.</p>
                        {provider.isNotebookRuntime ? (
                          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-3 text-xs leading-5 text-amber-900">Temporary compute warning: this provider may suspend sessions, restrict inbound networking or remove temporary storage. Persistent uptime is not guaranteed.</p>
                        ) : null}

                        {feedback ? (
                          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-live="polite">
                            <p className="text-xs font-semibold text-slate-900">{feedback.loading ? "Contacting provider and checking launch path" : feedback.providerVerified ? "Provider contacted successfully" : "Node launch attempt"}</p>
                            {feedback.error ? <p className={"mt-2 text-xs leading-5 " + (feedback.loading ? "text-slate-600" : "text-amber-800")}>{feedback.error}</p> : null}
                            {feedback.runtimeWarning ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">{feedback.runtimeWarning}</p> : null}
                            {feedback.regionsAvailable !== undefined && feedback.regionsAvailable !== null ? <p className="mt-1 text-[11px] text-slate-500">Live regions returned: {feedback.regionsAvailable}</p> : null}
                            {feedback.machinePlansAvailable !== undefined && feedback.machinePlansAvailable !== null ? <p className="mt-1 text-[11px] text-slate-500">Machine plans returned: {feedback.machinePlansAvailable}</p> : null}
                            {feedback.checks?.length ? <ul className="mt-3 space-y-2">
                              {feedback.checks.map(check => <li key={check.id} className="flex items-start gap-2">
                                {check.ready ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-700"/> : <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-700"/>}
                                <span className="min-w-0"><span className="block text-[11px] font-semibold text-slate-800">{check.label}</span><span className="mt-0.5 block text-[11px] leading-5 text-slate-600">{check.message}</span></span>
                              </li>)}
                            </ul> : null}
                            {feedback.noServerCreated ? <p className="mt-3 border-t border-slate-200 pt-3 text-[10px] leading-5 text-slate-500">Preflight only: no VM was created and no provider charges were incurred.</p> : null}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="mt-10 border-t border-slate-200 pt-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-base font-semibold text-slate-950">Your node deployments</h2><p className="mt-1 text-xs text-slate-500">Account-owned deployment history and real progress events</p></div>
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-semibold tabular-nums text-slate-600">{deployments.length} {deployments.length === 1 ? "deployment" : "deployments"}</span>
              </div>
              {historyError ? <p className="mt-4 text-xs leading-5 text-rose-700" role="alert">{historyError}</p> : null}
              {deployments.length === 0 ? (
                <div className="mt-4 flex flex-col items-start gap-3 border-y border-dashed border-slate-200 py-8 sm:flex-row sm:items-center">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><Boxes size={18}/></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-800">No node deployments yet</p>
                    <p className="mt-1 max-w-2xl text-xs leading-6 text-slate-500">Your connected provider accounts are listed above. A node appears here after a real VM is created, the Node Agent and Core are installed, and Beta peer and synchronization checks pass.</p>
                  </div>
                  <Link href="/providers" className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Connect another provider <ArrowRight size={14}/></Link>
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {deployments.map(deployment => {
                    const currentIndex = stageIndex(deployment.status);
                    const failed = ["failed", "cleanup_required"].includes(deployment.status);
                    const live = deployment.status === "ready";
                    return (
                      <article key={deployment.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        <div className="border-b border-slate-100 p-4 sm:p-5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-500">{deployment.provider}</p>
                              <h3 className="mt-1 break-all text-sm font-semibold text-slate-950">{deployment.id}</h3>
                              <p className="mt-1 text-xs text-slate-500">{deployment.region} · {deployment.plan}</p>
                            </div>
                            <span className={"inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-semibold " + (live ? "bg-emerald-50 text-emerald-700" : failed ? "bg-rose-50 text-rose-700" : "bg-blue-50 text-blue-700")}>
                              {live ? <CheckCircle2 size={12}/> : failed ? <XCircle size={12}/> : <LoaderCircle size={12} className="animate-spin"/>}
                              {displayStatus(deployment.status)}
                            </span>
                          </div>
                          <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
                            <div className={"h-full rounded-full transition-all " + (live ? "bg-emerald-500" : failed ? "bg-rose-500" : "bg-blue-600")} style={{ width: Math.max(0, Math.min(100, deployment.progress)) + "%" }}/>
                          </div>
                          <div className="mt-2 flex justify-between text-[10px] tabular-nums text-slate-500"><span>{deployment.progress}%</span><span>Updated {formatDate(deployment.updatedAt)}</span></div>
                        </div>

                        {live ? (
                          <div className="border-b border-emerald-100 bg-emerald-50/50 px-4 py-4 sm:px-5">
                            <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={16}/> This node is live</p>
                            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-xs text-emerald-900">
                              {deployment.publicIpv4 ? <span>IPv4: {deployment.publicIpv4}</span> : null}
                              {deployment.publicIpv6 ? <span>IPv6: {deployment.publicIpv6}</span> : null}
                              {deployment.providerResourceId ? <span>Provider ID: {deployment.providerResourceId}</span> : null}
                            </div>
                            {deployment.nodeAgentUrl ? <a href={deployment.nodeAgentUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Open node management <ArrowRight size={13}/></a> : null}
                          </div>
                        ) : null}

                        <div className="p-4 sm:p-5">
                          <h4 className="text-xs font-semibold text-slate-900">Node setup pipeline</h4>
                          <ol className="mt-3 space-y-3">
                            {NODE_STEPS.map((step, index) => {
                              const complete = live || (!failed && currentIndex > index);
                              const current = !failed && !live && currentIndex === index;
                              const Icon = complete ? CheckCircle2 : failed && currentIndex === index ? XCircle : current ? LoaderCircle : Circle;
                              return <li key={step.id} className="flex items-start gap-3">
                                <span className={"mt-0.5 " + (complete ? "text-emerald-600" : current ? "text-blue-700" : failed && currentIndex === index ? "text-rose-600" : "text-slate-300")}>
                                  <Icon size={15} className={current ? "animate-spin" : ""}/>
                                </span>
                                <span className="min-w-0">
                                  <span className={"block text-xs font-semibold " + (complete || current ? "text-slate-900" : "text-slate-500")}>{step.label}</span>
                                  <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{step.description}</span>
                                </span>
                              </li>;
                            })}
                          </ol>
                          {failed && deployment.errorMessage ? <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800">{deployment.errorCode ? deployment.errorCode + ": " : ""}{deployment.errorMessage}</p> : null}
                          {deployment.events.length ? (
                            <div className="mt-5 border-t border-slate-100 pt-4">
                              <h4 className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">Deployment activity</h4>
                              <ol className="mt-3 space-y-3">
                                {deployment.events.map((event, index) => <li key={deployment.id + "-" + index} className="flex gap-3">
                                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-slate-400"/>
                                  <div className="min-w-0"><p className="text-xs leading-5 text-slate-700">{event.message}</p><p className="mt-0.5 text-[10px] tabular-nums text-slate-400">{formatDate(event.createdAt)}</p></div>
                                </li>)}
                              </ol>
                            </div>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </section>

          <aside className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2"><LockKeyhole size={17} className="text-slate-500"/><h2 className="text-sm font-semibold text-slate-950">Provisioning protection</h2></div>
              <p className="mt-3 text-xs leading-6 text-slate-600">Run a node contacts your saved provider and checks the launch requirements first. No machine is created and no cost is incurred until a real provider adapter, trusted Beta bootstrap and explicit machine-price confirmation are available.</p>
              <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-amber-800"><AlertTriangle size={15} className="mt-0.5 shrink-0"/> Provider connections are visible and manageable now. VM creation remains gated until its provider lifecycle and Beta launch requirements are implemented.</div>
            </section>
            <section className="border-t border-slate-200 pt-5">
              <p className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">Next action</p>
              <h2 className="mt-2 text-lg font-semibold tracking-tight text-slate-950">Manage your connected infrastructure.</h2>
              <p className="mt-2 text-xs leading-6 text-slate-600">Connect additional VPS accounts, update provider authorization, or start a node preflight from the connected infrastructure list.</p>
              <Link href="/providers" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800">Explore providers <ArrowRight size={14}/></Link>
            </section>
          </aside>
        </div>
      </main>
    </>
  );
}
