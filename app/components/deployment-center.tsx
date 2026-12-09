"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle, ArrowRight, Boxes, CheckCircle2, Circle, Cloud, Database,
  LockKeyhole, LoaderCircle, Server, ShieldCheck, XCircle
} from "lucide-react";
import LiveIndicator from "./live-indicator";
import EvechainLoader from "./evechain-loader";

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
    return () => {
      active = false;
      window.clearInterval(poll);
      source.close();
    };
  }, []);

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
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Follow each server setup stage, inspect deployment events and find your node after it passes live network checks.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3"><LiveIndicator/><Link href="/providers" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800">Connected providers <ArrowRight size={14}/></Link></div>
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
                    <p className="mt-1 max-w-2xl text-xs leading-6 text-slate-500">When a provider deployment is accepted, its server, installation, Core build, RPC setup, peer checks and synchronization events will appear here. Provider connections alone do not create a server.</p>
                  </div>
                  <Link href="/providers" className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Connect a provider <ArrowRight size={14}/></Link>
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
              <p className="mt-3 text-xs leading-6 text-slate-600">Provider checks do not create cloud machines. A real server is created only after the provider lifecycle and shared Beta bootstrap are verified and the user confirms the selected machine and cost.</p>
              <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-amber-800"><AlertTriangle size={15} className="mt-0.5 shrink-0"/> VM creation remains disabled while the provider lifecycle and Beta launch prerequisites are incomplete.</div>
            </section>
            <section className="border-t border-slate-200 pt-5">
              <p className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">Next action</p>
              <h2 className="mt-2 text-lg font-semibold tracking-tight text-slate-950">Prepare your cloud account.</h2>
              <p className="mt-2 text-xs leading-6 text-slate-600">Connect a supported VPS provider and review its available regions and machine sizes. The node deployment action will appear when that provider is approved for real VM provisioning.</p>
              <Link href="/providers" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800">Explore providers <ArrowRight size={14}/></Link>
            </section>
          </aside>
        </div>
      </main>
    </>
  );
}
