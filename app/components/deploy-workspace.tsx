"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  Cloud,
  Database,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Server,
  ShieldCheck,
  Zap
} from "lucide-react";
import ProviderLogo from "./provider-logo";
import DeployWizard from "./deploy-wizard";

type Provider = {
  id: string;
  name: string;
  connected: boolean;
  catalogMode?: "plans" | "inventory" | "notebooks" | "sandboxes";
  connection?: {
    accountLabel?: string | null;
    connectedAt?: number;
    verifiedAt?: number;
  } | null;
  serverProvisioning?: boolean;
  sandboxProvisioning?: boolean;
};

type CapabilityState = {
  checkedAt?: string;
  ready?: boolean;
  databaseReady?: boolean;
  betaBootstrapReady?: boolean;
  provisioningEnabled?: boolean;
  code?: string;
  reason?: string;
};

type Deployment = {
  id: string;
  provider: string;
  status: string;
  progress?: number;
  region?: string | null;
  plan?: string | null;
  publicIpv4?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

type LaunchResult = Record<string, any> & {
  provider?: string;
  providerName?: string;
  checkedAt?: string;
  checks?: Array<{ id: string; label: string; ready: boolean; message: string }>;
};

function providerKind(provider: Provider) {
  if (provider.catalogMode === "notebooks") return "Notebook compute";
  if (provider.catalogMode === "sandboxes") return "Linux sandbox";
  if (provider.catalogMode === "inventory") return "Existing VPS";
  return "Cloud provider";
}

function deploymentStatus(status: string) {
  if (status === "ready") return "Live";
  if (status === "failed") return "Failed";
  if (status === "cleanup_required") return "Needs cleanup";
  if (status === "deleted") return "Deleted";
  return status.replaceAll("_", " ").replace(/\b\w/g, character => character.toUpperCase());
}

function deploymentTone(status: string) {
  if (status === "ready") return "text-emerald-700 dark:text-emerald-300";
  if (status === "failed" || status === "cleanup_required") return "text-rose-700 dark:text-rose-300";
  if (status === "deleted") return "text-slate-400";
  return "text-blue-700 dark:text-blue-300";
}

function timeLabel(value?: string | number | null) {
  if (!value) return "Not available";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || "The live deployment workspace could not be loaded.");
  }
  return data;
}

function StatusMark({ ready, pending = false }: { ready: boolean; pending?: boolean }) {
  if (pending) return <LoaderCircle size={16} className="animate-spin text-slate-400" aria-hidden="true"/>;
  return ready
    ? <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
    : <CircleAlert size={16} className="text-amber-600 dark:text-amber-400" aria-hidden="true"/>;
}

export default function DeployWorkspace({ initialProvider = null }: { initialProvider?: string | null }) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [capabilities, setCapabilities] = useState<CapabilityState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [checkingProvider, setCheckingProvider] = useState<string | null>(null);
  const [launchResult, setLaunchResult] = useState<LaunchResult | null>(null);
  const [launchError, setLaunchError] = useState("");

  const loadWorkspace = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const [providerResponse, deploymentResponse, capabilityResponse] = await Promise.all([
        fetch("/api/providers", { cache: "no-store", headers: { accept: "application/json" } }),
        fetch("/api/deployments?limit=10", { cache: "no-store", headers: { accept: "application/json" } }),
        fetch("/api/deployment/capabilities", { cache: "no-store", headers: { accept: "application/json" } })
      ]);
      const [providerData, deploymentData, capabilityData] = await Promise.all([
        providerResponse.json().catch(() => ({})),
        deploymentResponse.json().catch(() => ({})),
        capabilityResponse.json().catch(() => ({}))
      ]);
      if (!providerResponse.ok) {
        throw new Error(providerData?.error || "Connected provider information is unavailable.");
      }
      setProviders(Array.isArray(providerData.providers) ? providerData.providers : []);
      setDeployments(deploymentResponse.ok && Array.isArray(deploymentData.deployments) ? deploymentData.deployments : []);
      setCapabilities(deploymentData.capabilities || capabilityData || null);
      setUpdatedAt(new Date().toISOString());
      setError(
        !deploymentResponse.ok
          ? deploymentData?.error || "Recent deployment history is temporarily unavailable. Connected providers are still current."
          : !capabilityResponse.ok
            ? capabilityData?.reason || capabilityData?.error || "Launch readiness could not be refreshed."
            : ""
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The deployment workspace is unavailable.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(false);
    const timer = window.setInterval(() => void loadWorkspace(true), 20000);
    const onProviderChange = () => void loadWorkspace(true);
    window.addEventListener("evechain-provider-connections-changed", onProviderChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("evechain-provider-connections-changed", onProviderChange);
    };
  }, [loadWorkspace]);

  const connectedProviders = useMemo(
    () => providers.filter(provider => provider.connected),
    [providers]
  );
  const liveNodes = deployments.filter(item => item.status === "ready").length;
  const activeDeployments = deployments.filter(item =>
    !["ready", "failed", "cleanup_required", "deleted"].includes(item.status)
  ).length;
  const needsAttention = deployments.filter(item =>
    ["failed", "cleanup_required"].includes(item.status)
  ).length;

  const readinessChecks = [
    {
      id: "database",
      label: "Deployment database",
      ready: capabilities?.databaseReady === true,
      detail: capabilities?.databaseReady ? "Account deployment records are available." : "The deployment database is not ready."
    },
    {
      id: "beta",
      label: "Evechain Beta network",
      ready: capabilities?.betaBootstrapReady === true,
      detail: capabilities?.betaBootstrapReady ? "The trusted Beta bootstrap package is configured." : "The canonical genesis, commitment, software revisions and approved peers are not configured."
    },
    {
      id: "controller",
      label: "Node provisioning",
      ready: capabilities?.provisioningEnabled === true,
      detail: capabilities?.provisioningEnabled ? "The verified deployment controller is enabled." : "Automated server creation and node bootstrap are still fail-closed."
    }
  ];

  async function checkLaunch(provider: Provider) {
    setCheckingProvider(provider.id);
    setLaunchResult(null);
    setLaunchError("");
    try {
      const response = await fetch("/api/deployments", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ provider: provider.id }),
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok && ![409, 422].includes(response.status)) {
        throw new Error(data?.error || "The provider launch check could not be completed.");
      }
      setLaunchResult({
        ...data,
        provider: data.provider || provider.id,
        providerName: data.providerName || provider.name,
        checkedAt: new Date().toISOString()
      });
      await loadWorkspace(true);
    } catch (cause) {
      setLaunchError(cause instanceof Error ? cause.message : "The provider launch check failed.");
    } finally {
      setCheckingProvider(null);
    }
  }

  if (initialProvider) {
    return (
      <div className="mx-auto max-w-[1440px] px-5 pb-10 pt-7 sm:px-8 lg:px-12">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.17em] text-blue-700 dark:text-blue-300">Provider connection</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">Connect your provider</h1>
          </div>
          <Link href="/deploy" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <ArrowRight size={13} className="rotate-180"/> Back to Deploy
          </Link>
        </header>
        <DeployWizard/>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-10 pt-7 sm:px-7 lg:px-10">
      <header className="mb-7 flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-blue-700 dark:text-blue-300">Evechain workspace</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-4xl">Deploy</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Live provider connections and node launch readiness</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-[10px] font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-500"/>
            Live data · 20s refresh
          </span>
          <button type="button" onClick={() => void loadWorkspace(true)} disabled={refreshing || loading} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""}/> Refresh
          </button>
        </div>
      </header>

      {error ? <div className="mb-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200" role="alert">
        <AlertCircle size={16} className="mt-0.5 shrink-0"/>
        <div className="min-w-0 flex-1"><p className="font-semibold">Some live data needs attention</p><p className="mt-1 leading-5">{error}</p></div>
        <button type="button" onClick={() => void loadWorkspace(true)} className="shrink-0 font-semibold underline underline-offset-2">Retry</button>
      </div> : null}

      <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Deployment overview">
        {[
          { label: "Connected providers", value: loading ? "—" : String(connectedProviders.length), note: "Verified accounts", icon: Cloud },
          { label: "Live nodes", value: loading ? "—" : String(liveNodes), note: "Ready deployments", icon: Server },
          { label: "In progress", value: loading ? "—" : String(activeDeployments), note: "Active deployment records", icon: Activity },
          { label: "Needs attention", value: loading ? "—" : String(needsAttention), note: "Failed or cleanup required", icon: CircleAlert }
        ].map(item => {
          const Icon = item.icon;
          return <article key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] font-semibold uppercase tracking-[.13em] text-slate-500 dark:text-slate-400">{item.label}</p>
              <Icon size={16} className="text-slate-400"/>
            </div>
            <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums text-slate-950 dark:text-white">{item.value}</p>
            <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{item.note}</p>
          </article>;
        })}
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">Connected compute</h2>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Run a live launch check against an account you connected.</p>
            </div>
            <Link href="/providers" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              Add provider <ArrowUpRight size={12}/>
            </Link>
          </div>

          {loading && !providers.length ? <div className="grid min-h-56 place-items-center p-8 text-center">
            <div><LoaderCircle size={22} className="mx-auto animate-spin text-blue-600"/><p className="mt-3 text-xs text-slate-500">Loading connected providers…</p></div>
          </div> : connectedProviders.length ? <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
            {connectedProviders.map(provider => (
              <article key={provider.id} className="min-w-0 rounded-xl border border-slate-200 p-4 transition hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <ProviderLogo id={provider.id} name={provider.name} size={26}/>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-950 dark:text-white">{provider.name}</h3>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{providerKind(provider)}</p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <CheckCircle2 size={11}/> Connected
                  </span>
                </div>
                <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{provider.connection?.accountLabel || "Provider account verified"}</p>
                  <p className="mt-1 text-[9px] text-slate-400 dark:text-slate-500">Verified {timeLabel(provider.connection?.verifiedAt || provider.connection?.connectedAt)}</p>
                </div>
                {(provider.catalogMode === "notebooks" || provider.catalogMode === "sandboxes") ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[10px] leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  {provider.catalogMode === "notebooks" ? "Temporary sessions. Persistent node uptime is not guaranteed." : "Sandbox compute. Session limits and usage charges are controlled by the provider."}
                </p> : null}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void checkLaunch(provider)} disabled={checkingProvider !== null} className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-[10px] font-semibold text-white transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60">
                    {checkingProvider === provider.id ? <LoaderCircle size={12} className="animate-spin"/> : <Zap size={12}/>}
                    {checkingProvider === provider.id ? "Contacting " + provider.name + "…" : "Run a node on " + provider.name}
                  </button>
                  <Link href={"/deploy?provider=" + encodeURIComponent(provider.id) + "#provider-connection"} aria-label={"Manage " + provider.name + " connection"} className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
                    <ExternalLink size={13}/>
                  </Link>
                </div>
              </article>
            ))}
          </div> : <div className="px-5 py-12 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300"><Cloud size={21}/></span>
            <h3 className="mt-4 text-sm font-semibold text-slate-950 dark:text-white">No providers connected</h3>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500 dark:text-slate-400">Connect a cloud or compute account to inspect its live resources and check launch readiness.</p>
            <Link href="/providers" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200">
              Browse providers <ArrowRight size={13}/>
            </Link>
          </div>}
        </section>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="text-sm font-semibold text-slate-950 dark:text-white">Launch readiness</h2><p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Live production checks</p></div>
              <ShieldCheck size={17} className="text-slate-400"/>
            </div>
            <div className="mt-4 space-y-4">
              {readinessChecks.map(check => (
                <div key={check.id} className="flex items-start gap-2.5">
                  <StatusMark ready={check.ready} pending={!capabilities && loading}/>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{check.label}</p>
                      <span className={"text-[9px] font-semibold " + (check.ready ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>{!capabilities && loading ? "Checking" : check.ready ? "Ready" : "Pending"}</span>
                    </div>
                    <p className="mt-1 text-[10px] leading-5 text-slate-500 dark:text-slate-400">{capabilities ? check.detail : "Waiting for the live service response."}</p>
                  </div>
                </div>
              ))}
            </div>
            {capabilities?.reason ? <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-[10px] leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{capabilities.reason}</p> : null}
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[9px] text-slate-400 dark:border-slate-800">
              <span>Provisioning {capabilities?.provisioningEnabled ? "enabled" : "held"}</span>
              <span>Checked {timeLabel(capabilities?.checkedAt)}</span>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div><h2 className="text-sm font-semibold text-slate-950 dark:text-white">Recent deployments</h2><p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Latest account activity</p></div>
              <Link href="/deployments" className="text-[10px] font-semibold text-blue-700 hover:text-blue-900 dark:text-blue-300">View all</Link>
            </div>
            {deployments.length ? <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {deployments.slice(0, 4).map(item => (
                <Link key={item.id} href={"/deployments?deployment=" + encodeURIComponent(item.id)} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">{item.provider}</p>
                    <p className="mt-1 text-[9px] text-slate-400">{timeLabel(item.createdAt)}</p>
                  </div>
                  <span className={"shrink-0 text-[10px] font-semibold " + deploymentTone(item.status)}>{deploymentStatus(item.status)}</span>
                </Link>
              ))}
            </div> : <div className="mt-4 rounded-xl bg-slate-50 px-3 py-5 text-center dark:bg-slate-800/60">
              <Database size={17} className="mx-auto text-slate-400"/>
              <p className="mt-2 text-[10px] font-medium text-slate-600 dark:text-slate-300">No deployment records yet</p>
            </div>}
          </section>
        </aside>
      </div>

      {launchError ? <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200" role="alert">{launchError}</div> : null}
      {launchResult ? <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6" aria-live="polite">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.16em] text-blue-700 dark:text-blue-300">Provider preflight</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">{launchResult.providerName || launchResult.provider || "Provider"} · {launchResult.providerVerified ? "authorization verified" : "launch check"}</h2>
            <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Checked {timeLabel(launchResult.checkedAt)}</p>
          </div>
          <span className={"inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-[9px] font-semibold " + (launchResult.providerVerified ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300")}>
            {launchResult.providerVerified ? <CheckCircle2 size={11}/> : <CircleAlert size={11}/>}
            {launchResult.providerVerified ? "Provider verified" : "Check requires attention"}
          </span>
        </div>
        {launchResult.error ? <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{launchResult.error}</p> : null}
        {launchResult.runtimeWarning ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-[10px] leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{launchResult.runtimeWarning}</p> : null}
        {Array.isArray(launchResult.checks) ? <div className="mt-4 grid gap-3 md:grid-cols-2">
          {launchResult.checks.map((check: NonNullable<LaunchResult["checks"]>[number]) => (
            <div key={check.id} className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <StatusMark ready={check.ready}/>
              <div className="min-w-0"><p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{check.label}</p><p className="mt-1 text-[10px] leading-5 text-slate-500 dark:text-slate-400">{check.message}</p></div>
            </div>
          ))}
        </div> : null}
        {launchResult.hardwareSuitabilityEnforced === false ? <p className="mt-3 text-[10px] leading-5 text-slate-500 dark:text-slate-400">Machine suitability is your decision. Evechain does not reject a machine solely because its listed resources are modest.</p> : null}
        {launchResult.noServerCreated === true && launchResult.chargesIncurred === false ? <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-[10px] font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-300">
          <ShieldCheck size={14} className="text-emerald-600"/> No server was created. No provider charges were incurred by this check.
        </div> : null}
      </section> : null}

      <footer className="mt-6 flex flex-col gap-2 border-t border-slate-200 pt-4 text-[9px] text-slate-400 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <span>{updatedAt ? "Workspace refreshed " + timeLabel(updatedAt) : "Waiting for first live refresh"}</span>
        <span className="inline-flex items-center gap-1.5"><Activity size={11}/> Automatic refresh every 20 seconds</span>
      </footer>
    </div>
  );
}
