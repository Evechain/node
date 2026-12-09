"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  Cloud,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Server,
  ShieldCheck,
  Zap
} from "lucide-react";
import ProviderLogo from "./provider-logo";
import DeployWizard from "./deploy-wizard";
import OperationOverlay from "./operation-overlay";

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
  if (provider.catalogMode === "notebooks") return "Notebook";
  if (provider.catalogMode === "sandboxes") return "Sandbox";
  if (provider.catalogMode === "inventory") return "Existing VPS";
  return "Cloud";
}

function deploymentStatus(status: string) {
  if (status === "ready") return "Live";
  if (status === "failed") return "Failed";
  if (status === "cleanup_required") return "Cleanup";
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
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function StatusMark({ ready, pending = false }: { ready: boolean; pending?: boolean }) {
  if (pending) return <LoaderCircle size={15} className="animate-spin text-slate-400" aria-hidden="true"/>;
  return ready
    ? <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
    : <CircleAlert size={15} className="text-amber-600 dark:text-amber-400" aria-hidden="true"/>;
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
  const [creatingDeployment, setCreatingDeployment] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState("");
  const [selectedPlan, setSelectedPlan] = useState("");
  const [billingAcknowledged, setBillingAcknowledged] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [adminSetupToken, setAdminSetupToken] = useState("");
  const [launchResult, setLaunchResult] = useState<LaunchResult | null>(null);
  const [launchError, setLaunchError] = useState("");

  const loadWorkspace = useCallback(async (quiet = false) => {
    if (quiet) {
      setRefreshing(true);
      setError("");
    } else setLoading(true);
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
        throw new Error(providerData?.error || "Provider data is unavailable.");
      }
      setProviders(Array.isArray(providerData.providers) ? providerData.providers : []);
      setDeployments(deploymentResponse.ok && Array.isArray(deploymentData.deployments) ? deploymentData.deployments : []);
      setCapabilities(deploymentData.capabilities || capabilityData || null);
      setUpdatedAt(new Date().toISOString());
      setError(
        !deploymentResponse.ok
          ? deploymentData?.error || "Deployment history is unavailable."
          : !capabilityResponse.ok
            ? capabilityData?.reason || capabilityData?.error || "Launch checks are unavailable."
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
      label: "Database",
      ready: capabilities?.databaseReady === true,
      detail: capabilities?.databaseReady ? "Deployment records are available." : "The deployment database is not ready."
    },
    {
      id: "beta",
      label: "Beta network",
      ready: capabilities?.betaBootstrapReady === true,
      detail: capabilities?.betaBootstrapReady
        ? "The trusted Beta bootstrap package is configured."
        : "The canonical genesis, commitment, software revisions and approved peers are not configured."
    },
    {
      id: "controller",
      label: "Node provisioning",
      ready: capabilities?.provisioningEnabled === true,
      detail: capabilities?.provisioningEnabled
        ? "The verified deployment controller is enabled."
        : "Automated server creation and node bootstrap are not enabled."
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
        throw new Error(data?.error || "The provider check could not be completed.");
      }
      setLaunchResult({
        ...data,
        provider: data.provider || provider.id,
        providerName: data.providerName || provider.name,
        checkedAt: new Date().toISOString()
      });
      const firstPlan = data.plans?.[0];
      const firstRegion = (data.regions || []).find((region: any) => {
        const price = firstPlan?.priceByRegion?.[region.id];
        return !firstPlan?.priceByRegion || Boolean(price && (Number(price.monthly || 0) > 0 || Number(price.hourly || 0) > 0));
      });
      setSelectedRegion(String(firstRegion?.id || ""));
      setSelectedPlan(String(firstPlan?.id || ""));
      setBillingAcknowledged(false);
      setIdempotencyKey(data.createAllowed ? crypto.randomUUID() : "");
      setAdminSetupToken("");
      await loadWorkspace(true);
    } catch (cause) {
      setLaunchError(cause instanceof Error ? cause.message : "The provider check failed.");
    } finally {
      setCheckingProvider(null);
    }
  }

  async function createDeployment() {
    if (!launchResult?.provider || !selectedRegion || !selectedPlan || !billingAcknowledged || creatingDeployment) return;
    setCreatingDeployment(true);
    setLaunchError("");
    try {
      const requestKey = idempotencyKey || crypto.randomUUID();
      setIdempotencyKey(requestKey);
      const response = await fetch("/api/deployments", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          action: "create",
          provider: launchResult.provider,
          region: selectedRegion,
          plan: selectedPlan,
          acknowledgeBilling: true,
          idempotencyKey: requestKey
        }),
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || "The cloud server could not be created.");
      }
      setLaunchResult(previous => ({
        ...(previous || {}),
        ...data,
        provider: data.provider || launchResult.provider,
        providerName: data.providerName || launchResult.providerName,
        checkedAt: new Date().toISOString()
      }));
      setAdminSetupToken(String(data.adminSetupToken || ""));
      await loadWorkspace(true);
    } catch (cause) {
      setLaunchError(cause instanceof Error ? cause.message : "The cloud server could not be created.");
    } finally {
      setCreatingDeployment(false);
    }
  }


  const launchResultError = String(launchResult?.error || "");
  const selectedMachine = launchResult?.plans?.find((plan: any) => String(plan.id) === selectedPlan) || null;
  const selectedRegionRate = selectedMachine?.priceByRegion
    ? selectedMachine.priceByRegion[selectedRegion]
    : selectedMachine
      ? { monthly: selectedMachine.monthly, hourly: selectedMachine.hourly }
      : null;
  const selectedMachineHasPrice = Boolean(
    selectedRegionRate && (Number(selectedRegionRate.monthly || 0) > 0 || Number(selectedRegionRate.hourly || 0) > 0)
  );
  const selectableRegions = (launchResult?.regions || []).filter((region: any) => {
    if (!selectedMachine?.priceByRegion) return true;
    const price = selectedMachine.priceByRegion[region.id];
    return Boolean(price && (Number(price.monthly || 0) > 0 || Number(price.hourly || 0) > 0));
  });

  if (initialProvider) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-10 pt-5 sm:px-7 sm:pt-7 lg:px-10">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700 dark:text-blue-300">Provider setup</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">Connect provider</h1>
          </div>
          <Link href="/deploy" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <ArrowRight size={14} className="rotate-180"/> Back
          </Link>
        </header>
        <DeployWizard/>
      </div>
    );
  }

  const metrics = [
    { label: "Providers", value: loading ? "—" : String(connectedProviders.length), icon: Cloud },
    { label: "Live nodes", value: loading ? "—" : String(liveNodes), icon: Server },
    { label: "In progress", value: loading ? "—" : String(activeDeployments), icon: Activity },
    { label: "Attention", value: loading ? "—" : String(needsAttention), icon: CircleAlert }
  ];

  return (
    <>
      <OperationOverlay
        status={creatingDeployment || checkingProvider ? "running" : launchError || launchResultError || error ? "error" : null}
        title={creatingDeployment ? "Creating your node server" : checkingProvider ? "Checking provider readiness" : launchError || launchResultError ? "Provider check needs attention" : "Live data unavailable"}
        message={creatingDeployment
          ? "Evechain has sent the server request to your connected provider and is waiting for its response."
          : checkingProvider
            ? "Checking account access, available regions, machine plans and node launch requirements."
            : launchError || launchResultError || error}
        onDismiss={() => {
          if (launchError) setLaunchError("");
          else if (launchResultError) setLaunchResult(current => current ? { ...current, error: "" } : current);
          else if (error) setError("");
        }}
      />
      <div className="mx-auto w-full max-w-[1440px] min-w-0 px-4 pb-8 pt-4 sm:px-7 sm:pt-7 lg:px-10">
      <header className="relative mb-5 overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-5 py-6 text-white shadow-lg shadow-slate-950/10 sm:mb-6 sm:px-8 sm:py-8">
        <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-blue-500/20 blur-3xl" aria-hidden="true"/>
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[.2em] text-blue-300">Node operations</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl lg:text-5xl">Deploy</h1>
            <p className="mt-2 text-sm text-slate-300">Launch and monitor your nodes.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3 text-xs font-semibold text-slate-200">
              <span className="size-2 animate-pulse rounded-full bg-emerald-400" aria-hidden="true"/>
              Live
            </span>
            <button
              type="button"
              onClick={() => void loadWorkspace(true)}
              disabled={refreshing || loading}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/15 disabled:cursor-wait disabled:opacity-50"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""}/>
              {refreshing ? "Updating" : "Refresh"}
            </button>
            <Link href="/providers" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-slate-950 transition hover:bg-blue-50">
              Add provider <ArrowUpRight size={14}/>
            </Link>
          </div>
        </div>
      </header>

      <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Deployment overview">
        {metrics.map(item => {
          const Icon = item.icon;
          return (
            <article key={item.label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-[10px] font-bold uppercase tracking-[.12em] text-slate-500 dark:text-slate-400">{item.label}</p>
                <Icon size={16} className="shrink-0 text-slate-400" aria-hidden="true"/>
              </div>
              <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums text-slate-950 dark:text-white sm:text-4xl">{item.value}</p>
            </article>
          );
        })}
      </section>

      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(290px,.85fr)] xl:gap-5">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-slate-950 dark:text-white">Compute providers</h2>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Connected accounts</p>
            </div>
            <Link href="/providers" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              Manage <ArrowUpRight size={13}/>
            </Link>
          </div>

          {loading && !providers.length ? (
            <div className="grid min-h-48 place-items-center p-8 text-center">
              <div><LoaderCircle size={22} className="mx-auto animate-spin text-blue-600"/><p className="mt-3 text-xs text-slate-500">Loading providers…</p></div>
            </div>
          ) : connectedProviders.length ? (
            <>
            {!connectedProviders.some(provider => provider.serverProvisioning === true) ? (
              <div className="mx-3 mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/25 sm:mx-4">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">Connect a VPS provider to deploy a node</p>
                <p className="mt-1 text-[10px] leading-5 text-amber-800 dark:text-amber-300">Daytona sandboxes and Kaggle notebooks are not public VPS hosts. DigitalOcean and Hetzner Cloud are the first providers with real Evechain VM creation.</p>
                <Link href="/providers" className="mt-2 inline-flex min-h-8 items-center gap-1 text-[10px] font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300">Connect a VPS provider <ArrowRight size={12}/></Link>
              </div>
            ) : null}
            <div className="grid min-w-0 gap-3 p-3 sm:grid-cols-2 sm:p-4">
              {connectedProviders.map(provider => (
                <article key={provider.id} className="min-w-0 rounded-xl border border-slate-200 p-3.5 transition hover:border-slate-300 hover:shadow-sm dark:border-slate-700 dark:hover:border-slate-600 sm:p-4">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderLogo id={provider.id} name={provider.name} size={30}/>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-slate-950 dark:text-white">{provider.name}</h3>
                        <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{providerKind(provider)}</p>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                      <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/> Connected
                    </span>
                  </div>
                  <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400" title={provider.connection?.accountLabel || undefined}>
                    {provider.connection?.accountLabel || "Account verified"}
                  </p>
                  {(provider.catalogMode === "notebooks" || provider.catalogMode === "sandboxes") ? (
                    <p className="mt-2 text-[10px] text-amber-700 dark:text-amber-300">
                      {provider.catalogMode === "notebooks" ? "Notebook runtime · not a VPS" : "Sandbox runtime · no public P2P VPS"}
                    </p>
                  ) : null}
                  <div className="mt-3 grid grid-cols-[minmax(0,1fr)_40px] gap-2">
                    <button
                      type="button"
                      onClick={() => void checkLaunch(provider)}
                      disabled={checkingProvider !== null || provider.serverProvisioning !== true}
                      className="inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-2.5 text-center text-[10px] font-semibold leading-tight text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45 sm:text-[11px]"
                    >
                      {checkingProvider === provider.id ? <LoaderCircle size={13} className="shrink-0 animate-spin"/> : <Zap size={13} className="shrink-0"/>}
                      <span className="min-w-0">{checkingProvider === provider.id ? "Checking…" : provider.serverProvisioning === true ? "Run a node on " + provider.name : "Not a VPS host"}</span>
                    </button>
                    <Link
                      href={"/deploy?provider=" + encodeURIComponent(provider.id) + "#provider-connection"}
                      aria-label={"Manage " + provider.name + " connection"}
                      className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ExternalLink size={14}/>
                    </Link>
                  </div>
                </article>
              ))}
            </div>
            </>
          ) : (
            <div className="px-5 py-10 text-center sm:py-12">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300"><Cloud size={21}/></span>
              <h3 className="mt-3 text-sm font-semibold text-slate-950 dark:text-white">No providers connected</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Connect a provider to get started.</p>
              <Link href="/providers" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200">
                Browse providers <ArrowRight size={14}/>
              </Link>
            </div>
          )}
        </section>

        <aside className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold tracking-tight text-slate-950 dark:text-white">Launch checks</h2>
              <ShieldCheck size={17} className="text-slate-400" aria-hidden="true"/>
            </div>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {readinessChecks.map(check => (
                <div key={check.id} className="flex min-w-0 items-center justify-between gap-3 py-3 first:pt-1 last:pb-1" title={check.detail}>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <StatusMark ready={check.ready} pending={!capabilities && loading}/>
                    <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">{check.label}</span>
                  </div>
                  <span className={"shrink-0 text-[10px] font-semibold " + (check.ready ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>
                    {!capabilities && loading ? "Checking" : check.ready ? "Ready" : "Pending"}
                  </span>
                </div>
              ))}
            </div>
            {capabilities?.reason ? (
              <p className="mt-3 line-clamp-2 rounded-lg bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" title={capabilities.reason}>{capabilities.reason}</p>
            ) : null}
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[9px] text-slate-400 dark:border-slate-800">
              <span>Provisioning {capabilities?.provisioningEnabled ? "on" : "paused"}</span>
              <span className="truncate">Checked {timeLabel(capabilities?.checkedAt)}</span>
            </div>
          </section>

          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-slate-950 dark:text-white">Recent deployments</h2>
              <Link href="/deployments" className="shrink-0 text-[10px] font-semibold text-blue-700 hover:text-blue-900 dark:text-blue-300">View all</Link>
            </div>
            {deployments.length ? (
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {deployments.slice(0, 4).map(item => (
                  <Link key={item.id} href={"/deployments?deployment=" + encodeURIComponent(item.id)} className="flex min-w-0 items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">{item.provider}</p>
                      <p className="mt-0.5 truncate text-[9px] text-slate-400">{timeLabel(item.createdAt)}</p>
                    </div>
                    <span className={"shrink-0 text-[10px] font-semibold " + deploymentTone(item.status)}>{deploymentStatus(item.status)}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="mt-3 rounded-xl bg-slate-50 px-3 py-6 text-center dark:bg-slate-800/60">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">No deployments yet</p>
              </div>
            )}
          </section>
        </aside>
      </div>

      {launchResult ? (
        <section className="mt-4 min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5" aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-[.16em] text-blue-700 dark:text-blue-300">Preflight result</p>
              <h2 className="mt-1 break-words text-base font-semibold text-slate-950 dark:text-white">{launchResult.providerName || launchResult.provider || "Provider"} · {launchResult.providerVerified ? "Verified" : "Review required"}</h2>
              <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{timeLabel(launchResult.checkedAt)}</p>
            </div>
            <span className={"inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold " + (launchResult.providerVerified ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300")}>
              {launchResult.providerVerified ? <CheckCircle2 size={12}/> : <CircleAlert size={12}/>}
              {launchResult.providerVerified ? "Connected" : "Not verified"}
            </span>
          </div>
          {launchResult.runtimeWarning ? <p className="mt-3 break-words rounded-lg bg-amber-50 px-3 py-2.5 text-[10px] leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{launchResult.runtimeWarning}</p> : null}
          {Array.isArray(launchResult.plans) && launchResult.createAllowed === true && !launchResult.deployment ? (
            <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Choose your server</h3>
                <p className="mt-1 text-[10px] leading-5 text-slate-500 dark:text-slate-400">The machine is created in your own provider account. Evechain charges no hosting fee; the provider bills you directly.</p>
              </div>
              <label className="grid gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                Region
                <select value={selectedRegion} onChange={event => setSelectedRegion(event.target.value)} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                  {selectableRegions.map((region: any) => <option key={region.id} value={region.id}>{region.name || region.id}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                Machine
                <select value={selectedPlan} onChange={event => {
                  const nextPlan = (launchResult.plans || []).find((plan: any) => String(plan.id) === event.target.value);
                  setSelectedPlan(event.target.value);
                  const nextRegion = (launchResult.regions || []).find((region: any) => {
                    const price = nextPlan?.priceByRegion?.[region.id];
                    return !nextPlan?.priceByRegion || Boolean(price && (Number(price.monthly || 0) > 0 || Number(price.hourly || 0) > 0));
                  });
                  if (nextRegion) setSelectedRegion(String(nextRegion.id));
                }} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                  {(launchResult.plans || []).map((plan: any) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} · {plan.vcpus} vCPU · {plan.memoryGb} GB RAM · {plan.diskGb} GB · {plan.monthly ? plan.priceCurrency + " " + plan.monthly + "/mo" : plan.priceCurrency + " " + plan.hourly + "/hr"}
                    </option>
                  ))}
                </select>
              </label>
              {selectedMachine ? (
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 dark:text-slate-400">Provider estimate</span>
                    {selectedMachineHasPrice ? (
                      <strong className="text-sm font-semibold text-slate-950 dark:text-white">
                        {selectedMachine.priceCurrency} {selectedRegionRate.monthly || selectedRegionRate.hourly}
                        <span className="ml-1 text-[10px] font-normal text-slate-500 dark:text-slate-400">{selectedRegionRate.monthly ? "/month" : "/hour"}</span>
                      </strong>
                    ) : (
                      <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">No price in this region</span>
                    )}
                  </div>
                  <p className="mt-2 text-[10px] leading-5 text-slate-500 dark:text-slate-400">Estimate excludes any separate bandwidth, public IP, storage, backup, tax or usage charges not included in the provider catalogue.</p>
                </div>
              ) : null}
              <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                <input type="checkbox" checked={billingAcknowledged} onChange={event => setBillingAcknowledged(event.target.checked)} className="mt-1 size-4 shrink-0 accent-blue-700"/>
                <span>I approve creating this server in my provider account and understand the provider may bill for compute, IP addresses, storage, bandwidth and taxes.</span>
              </label>
              <button type="button" onClick={() => void createDeployment()} disabled={!billingAcknowledged || !selectedRegion || !selectedPlan || !selectedMachineHasPrice || creatingDeployment} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                {creatingDeployment ? <LoaderCircle size={14} className="animate-spin"/> : <Zap size={14}/>}
                {creatingDeployment ? "Creating server…" : "Confirm and create server"}
              </button>
              {launchResult.betaBootstrapReady !== true ? <p className="text-[10px] leading-5 text-amber-800 dark:text-amber-300">The VM and Node Agent will be installed, but this deployment cannot start a shared Beta node until Evechain publishes the canonical Beta trust package.</p> : null}
            </div>
          ) : null}
          {launchResult.deployment ? (
            <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Deployment accepted</h3>
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">Provisioning</span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">Deployment ID · {launchResult.deployment.id}</p>
              {launchResult.publicIpv4 ? <p className="break-all text-xs text-slate-700 dark:text-slate-200">Public IPv4 · {launchResult.publicIpv4}</p> : null}
              {launchResult.nodeAgentUrl ? <a href={launchResult.nodeAgentUrl + "/api/healthz"} target="_blank" rel="noreferrer" className="break-all text-xs font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300">Open Node Agent health · {launchResult.nodeAgentUrl}/api/healthz</a> : <p className="text-xs text-slate-500 dark:text-slate-400">The provider is assigning a public IP address.</p>}
              {adminSetupToken ? (
                <div className="mt-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">One-time administrator setup token</p>
                  <code className="mt-2 block break-all rounded-lg bg-slate-50 p-2 text-[11px] text-slate-800 dark:bg-slate-950 dark:text-slate-200">{adminSetupToken}</code>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(adminSetupToken)} className="mt-2 min-h-9 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">Copy token</button>
                  <p className="mt-2 text-[10px] leading-5 text-slate-500 dark:text-slate-400">Save this token now. It is shown only in this response and is required to create the first Node Agent administrator.</p>
                </div>
              ) : null}
              {launchResult.activationMessage ? <p className="rounded-lg bg-amber-50 p-3 text-[10px] leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{launchResult.activationMessage}</p> : null}
            </div>
          ) : null}
          {Array.isArray(launchResult.checks) ? (
            <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">
              {launchResult.checks.map((check: NonNullable<LaunchResult["checks"]>[number]) => (
                <div key={check.id} className="flex min-w-0 items-start gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <StatusMark ready={check.ready}/>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{check.label}</p>
                    <p className="mt-0.5 break-words text-[10px] leading-4 text-slate-500 dark:text-slate-400">{check.message}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {launchResult.hardwareSuitabilityEnforced === false ? <p className="mt-3 text-[10px] text-slate-500 dark:text-slate-400">Machine suitability remains your decision.</p> : null}
          {launchResult.noServerCreated === true && launchResult.chargesIncurred === false ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-[10px] font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-300">
              <ShieldCheck size={14} className="text-emerald-600"/>
              No server created. No charges from this check.
            </div>
          ) : null}
        </section>
      ) : null}

      <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[9px] text-slate-400 dark:border-slate-800">
        <span>{updatedAt ? "Updated " + timeLabel(updatedAt) : "Waiting for live data"}</span>
        <span className="inline-flex items-center gap-1.5"><Activity size={11}/> Auto-refresh · 20s</span>
      </footer>
      </div>
    </>
  );
}
