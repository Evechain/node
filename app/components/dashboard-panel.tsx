"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowRight, CheckCircle2, ChevronRight, Cloud, Database,
  Layers3, RefreshCw, Server, ShieldCheck, TerminalSquare, Zap, XCircle
} from "lucide-react";
import HomeAvailability from "./home-availability";
import OperationOverlay from "./operation-overlay";
import ProviderLogo from "./provider-logo";

type Provider = {
  id: string;
  name: string;
  accountInspection?: boolean;
  serverProvisioning?: boolean;
  connected?: boolean;
  catalogMode?: "plans" | "inventory" | "notebooks" | "sandboxes";
  connection?: { accountLabel?: string | null; connectedAt?: number; verifiedAt?: number } | null;
};

type Capabilities = {
  databaseReady?: boolean;
  betaBootstrapReady?: boolean;
  betaGenesis?: { published?: boolean };
  provisioningEnabled?: boolean;
  reason?: string;
  code?: string;
};

type Deployment = {
  id: string;
  provider: string;
  status: string;
  progress: number;
  region?: string;
  plan?: string;
  publicIpv4?: string | null;
  createdAt: string;
  updatedAt: string;
};

function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function timeAgo(value?: string) {
  if (!value) return "No recent activity";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Recently";
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const absolute = Math.abs(seconds);
  const unit = absolute < 60 ? "second" : absolute < 3600 ? "minute" : absolute < 86400 ? "hour" : "day";
  const divisor = unit === "second" ? 1 : unit === "minute" ? 60 : unit === "hour" ? 3600 : 86400;
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(
    Math.round(seconds / divisor),
    unit as Intl.RelativeTimeFormatUnit
  );
}

function isFailed(status: string) {
  return status === "failed" || status === "cleanup_required";
}

function isLive(status: string) {
  return status === "ready";
}

function isActive(status: string) {
  return status !== "ready" && !isFailed(status) && status !== "deleted";
}

function statusLabel(status: string) {
  if (status === "ready") return "Live";
  if (status === "failed") return "Failed";
  if (status === "cleanup_required") return "Cleanup";
  if (status === "deleted") return "Deleted";
  return status.replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());
}

function MetricCard({
  label, value, detail, icon: Icon, tone = "neutral"
}: {
  label: string;
  value: string | number;
  detail: string;
  icon: typeof Server;
  tone?: "neutral" | "blue" | "green" | "amber";
}) {
  const toneClass = {
    neutral: "bg-slate-100 text-slate-600",
    blue: "bg-blue-50 text-blue-700",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700"
  }[tone];

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">{label}</p>
          <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">{value}</p>
          <p className="mt-1 text-[10px] text-slate-500">{detail}</p>
        </div>
        <span className={"grid size-9 shrink-0 place-items-center rounded-xl " + toneClass}><Icon size={17}/></span>
      </div>
    </article>
  );
}

function CheckRow({ label, ready, pending = false }: { label: string; ready: boolean; pending?: boolean }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <span className={"grid size-7 shrink-0 place-items-center rounded-lg " + (ready ? "bg-emerald-50 text-emerald-700" : pending ? "bg-slate-100 text-slate-400" : "bg-amber-50 text-amber-700")}>
        {ready ? <CheckCircle2 size={14}/> : <XCircle size={14}/>}
      </span>
      <span className="min-w-0 flex-1 text-xs font-medium text-slate-700">{label}</span>
      <span className={"text-[9px] font-bold uppercase tracking-[.08em] " + (ready ? "text-emerald-700" : pending ? "text-slate-400" : "text-amber-700")}>
        {ready ? "Ready" : pending ? "Checking" : "Pending"}
      </span>
    </div>
  );
}

function DeploymentRow({ deployment }: { deployment: Deployment }) {
  const live = isLive(deployment.status);
  const failed = isFailed(deployment.status);
  const tone = live
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : failed
      ? "border-rose-200 bg-rose-50 text-rose-800"
      : deployment.status === "deleted"
        ? "border-slate-200 bg-slate-100 text-slate-600"
        : "border-blue-200 bg-blue-50 text-blue-800";

  return (
    <div className="rounded-xl px-3 py-3 transition hover:bg-slate-50">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Server size={16}/></span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900">{deployment.id}</p>
            <p className="mt-1 truncate text-[10px] text-slate-500">{deployment.provider} · {deployment.region || "Region pending"} · {timeAgo(deployment.updatedAt)}</p>
          </div>
        </div>
        <span className={"shrink-0 rounded-full border px-2 py-1 text-[9px] font-bold " + tone}>{statusLabel(deployment.status)}</span>
      </div>
      <div className="ml-12 mt-3 flex items-center gap-3">
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100">
          <div className={"h-full rounded-full " + (live ? "bg-emerald-500" : failed ? "bg-rose-500" : "bg-blue-600")} style={{ width: Math.max(0, Math.min(100, deployment.progress || 0)) + "%" }}/>
        </div>
        <span className="w-8 text-right text-[9px] tabular-nums text-slate-500">{deployment.progress || 0}%</span>
        <Link href="/deployments" aria-label="Open deployments" className="text-slate-400 hover:text-slate-800"><ChevronRight size={14}/></Link>
      </div>
    </div>
  );
}

export default function DashboardPanel() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");

  const load = useCallback(async (manual = false) => {
    if (manual) {
      setRefreshing(true);
      setError("");
    }
    try {
      const [providerResponse, deploymentResponse] = await Promise.all([
        fetch("/api/providers", { cache: "no-store" }),
        fetch("/api/deployments?limit=8", { cache: "no-store" })
      ]);
      const [providerData, deploymentData] = await Promise.all([
        providerResponse.json().catch(() => ({})),
        deploymentResponse.json().catch(() => ({}))
      ]);

      if (!providerResponse.ok) throw new Error(providerData.error || "Provider data unavailable.");
      if (!deploymentResponse.ok) throw new Error(deploymentData.error || "Deployment data unavailable.");

      setProviders(Array.isArray(providerData.providers) ? providerData.providers : []);
      setDeployments(Array.isArray(deploymentData.deployments) ? deploymentData.deployments : []);
      setCapabilities(deploymentData.capabilities || null);
      setError("");
      setUpdatedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Workspace data could not be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const connectedProviders = useMemo(() => providers.filter(provider => provider.connected), [providers]);
  const metrics = useMemo(() => ({
    total: deployments.length,
    live: deployments.filter(deployment => isLive(deployment.status)).length,
    active: deployments.filter(deployment => isActive(deployment.status)).length,
    attention: deployments.filter(deployment => isFailed(deployment.status)).length
  }), [deployments]);

  return (
    <>
      <OperationOverlay
        status={error ? "error" : null}
        title="Dashboard data unavailable"
        message={error}
        actionLabel={error ? "Retry" : undefined}
        onAction={() => void load(true)}
        onDismiss={() => setError("")}
      />
      <main id="main-content" className="mx-auto w-full max-w-[1580px] px-4 pb-16 pt-7 sm:px-7 lg:px-10 lg:pt-9">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-[-.04em] text-slate-950 sm:text-3xl">Dashboard</h1>
            <p className="mt-1 text-[10px] text-slate-500">{loading ? "Loading workspace data…" : updatedAt ? "Updated " + formatDate(updatedAt) : "Workspace overview"}</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void load(true)} disabled={refreshing} aria-label="Refresh dashboard" className="grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""}/>
            </button>
            <Link href="/deploy" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-950 px-3.5 text-[11px] font-semibold text-white hover:bg-slate-800"><Zap size={13}/> Deploy <ArrowRight size={13}/></Link>
          </div>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Workspace metrics">
          <MetricCard label="Deployments" value={metrics.total} detail="Recent records" icon={Layers3}/>
          <MetricCard label="Live nodes" value={metrics.live} detail="Ready for operation" icon={Activity} tone="green"/>
          <MetricCard label="In progress" value={metrics.active} detail="Active pipeline stages" icon={RefreshCw} tone="blue"/>
          <MetricCard label="Needs attention" value={metrics.attention} detail="Failed or cleanup required" icon={ShieldCheck} tone="amber"/>
          <MetricCard label="Providers" value={connectedProviders.length} detail="Connected accounts" icon={Cloud}/>
        </section>

        <section className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,.65fr)]">
          <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-950">Recent deployments</h2>
                <p className="mt-1 text-[10px] text-slate-500">Latest node activity</p>
              </div>
              <Link href="/deployments" className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700">View all <ArrowRight size={12}/></Link>
            </div>
            {deployments.length ? (
              <div className="mt-3 divide-y divide-slate-100">
                {deployments.slice(0, 6).map(deployment => <DeploymentRow key={deployment.id} deployment={deployment}/>)}
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
                <span className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><Server size={17}/></span>
                <p className="mt-3 text-xs font-semibold text-slate-900">No deployments yet</p>
                <Link href="/deploy" className="mt-3 inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700">Start with Deploy <ArrowRight size={11}/></Link>
              </div>
            )}
          </article>

          <aside className="space-y-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-slate-950">Readiness</h2>
                <Link href="/status" className="text-[10px] font-semibold text-blue-700">Details</Link>
              </div>
              <div className="mt-2 divide-y divide-slate-100">
                <CheckRow label="Workspace database" ready={capabilities?.databaseReady === true} pending={!capabilities}/>
                <CheckRow label="Canonical Beta genesis published" ready={capabilities?.betaGenesis?.published === true} pending={!capabilities}/>
                <CheckRow label="Signed Beta manifest and providers" ready={capabilities?.betaBootstrapReady === true} pending={!capabilities}/>
                <CheckRow label="Node provisioning" ready={capabilities?.provisioningEnabled === true} pending={!capabilities}/>
              </div>
              {capabilities?.reason ? <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[10px] leading-5 text-slate-600">{capabilities.reason}</p> : null}
            </section>
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-slate-950">Network status</h2>
                <HomeAvailability/>
              </div>
            </section>
          </aside>
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-950">Connected providers</h2>
              <p className="mt-1 text-[10px] text-slate-500">Accounts available for node launch checks</p>
            </div>
            <Link href="/providers" className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700">Manage providers <ArrowRight size={12}/></Link>
          </div>
          {connectedProviders.length ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {connectedProviders.slice(0, 6).map(provider => (
                <article key={provider.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-3">
                  <ProviderLogo id={provider.id} name={provider.name} size={24}/>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold text-slate-900">{provider.name}</p>
                    <p className="truncate text-[9px] text-slate-500">{provider.connection?.accountLabel || "Connected"}{provider.catalogMode === "sandboxes" ? " · Persistent sandbox" : provider.catalogMode === "notebooks" ? " · Temporary compute" : ""}</p>
                  </div>
                  <Link href={"/deployments?provider=" + encodeURIComponent(provider.id)} aria-label={"Open " + provider.name + " deployment"} className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-slate-100 px-2 text-[9px] font-semibold text-slate-700 hover:bg-slate-200">Run node <ArrowRight size={10}/></Link>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-200 px-4 py-5">
              <p className="text-[11px] text-slate-500">No provider accounts connected.</p>
              <Link href="/deploy" className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700">Connect a provider <ArrowRight size={11}/></Link>
            </div>
          )}
        </section>

        <section className="mt-6 grid gap-3 sm:grid-cols-2">
          <Link href="/deploy" className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:bg-slate-50">
            <span className="grid size-10 place-items-center rounded-xl bg-slate-950 text-white"><Zap size={17}/></span>
            <span className="min-w-0 flex-1"><strong className="block text-xs font-semibold text-slate-900">Deploy a node</strong><small className="mt-1 block text-[10px] text-slate-500">Choose and connect infrastructure</small></span>
            <ArrowRight size={15} className="text-slate-400 transition group-hover:translate-x-0.5"/>
          </Link>
          <Link href="/console" className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:bg-slate-50">
            <span className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-600"><TerminalSquare size={17}/></span>
            <span className="min-w-0 flex-1"><strong className="block text-xs font-semibold text-slate-900">Operator console</strong><small className="mt-1 block text-[10px] text-slate-500">Manage an existing node</small></span>
            <ArrowRight size={15} className="text-slate-400 transition group-hover:translate-x-0.5"/>
          </Link>
        </section>
      </main>
    </>
  );
}
