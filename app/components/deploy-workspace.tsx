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
  betaBootstrapChecks?: Array<{ key: string; label: string; configured: boolean }>;
  missingBetaTrustInputs?: string[];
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
  stage?: string;
  message?: string;
  codespaceName?: string | null;
  providerResourceId?: string | null;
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
  if (provider.catalogMode === "sandboxes") return provider.id === "github-codespaces" ? "Codespaces" : "Sandbox";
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

function isDeploymentInProgress(item: Deployment) {
  if (item.provider === "kaggle" && item.status === "blocked" && item.stage === "kaggle_compute_quota") {
    return true;
  }
  return new Set([
    "queued",
    "running",
    "creating_server",
    "server_created",
    "bootstrapping_os",
    "installing_dependencies",
    "building_core",
    "installing_node_agent",
    "verifying_beta_network",
    "creating_node_identity",
    "waiting_for_beta_trust",
    "waiting_for_sync",
    "starting_codespace",
    "waiting_for_agent",
    "preparing_runtime",
    "notebook_submitted",
    "notebook_running"
  ]).has(String(item.status || "").toLowerCase());
}

function progressValue(item: Deployment) {
  const value = Number(item.progress);
  if (!Number.isFinite(value)) return item.status === "queued" ? 4 : 8;
  return Math.max(0, Math.min(100, value));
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
  const [selectedRuntimeId, setSelectedRuntimeId] = useState("");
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
        fetch("/api/deployments?limit=50", { cache: "no-store", headers: { accept: "application/json" } }),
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
      let nextDeployments: Deployment[] = deploymentResponse.ok && Array.isArray(deploymentData.deployments) ? deploymentData.deployments : [];
      const activeTemporaryProviders = new Set(
        nextDeployments
          .filter(item =>
            ["queued", "running", "ready"].includes(item.status) ||
            (item.provider === "kaggle" && (
              (item.status === "failed" && item.stage === "network_unavailable") ||
              (item.status === "blocked" && item.stage === "kaggle_compute_quota")
            ))
          )
          .map(item => item.provider)
      );
      const runtimeStatusChecks = [
        ...(activeTemporaryProviders.has("daytona")
          ? [fetch("/api/providers/daytona/node", { cache: "no-store", headers: { accept: "application/json" } })]
          : []),
        ...(activeTemporaryProviders.has("kaggle")
          ? [fetch("/api/providers/kaggle/node", { cache: "no-store", headers: { accept: "application/json" } })]
          : [])
      ];
      if (runtimeStatusChecks.length) {
        try {
          await Promise.all(runtimeStatusChecks);
          const refreshedResponse = await fetch("/api/deployments?limit=50", { cache: "no-store", headers: { accept: "application/json" } });
          const refreshedData = await refreshedResponse.json().catch(() => ({}));
          if (refreshedResponse.ok && Array.isArray(refreshedData.deployments)) {
            nextDeployments = refreshedData.deployments;
          }
        } catch {
          // Keep the last known deployment status visible when a temporary provider cannot be reached.
        }
      }
      setDeployments(nextDeployments);
      setLaunchResult(previous => {
        if (!previous?.job?.id) return previous;
        const currentJob = nextDeployments.find((item: Deployment) => item.id === previous.job.id);
        return currentJob
          ? { ...previous, job: { ...previous.job, status: currentJob.status, stage: currentJob.stage, message: currentJob.message, updatedAt: currentJob.updatedAt } }
          : previous;
      });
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
  const activeDeploymentItems = useMemo(
    () => deployments
      .filter(isDeploymentInProgress)
      .sort((left, right) => new Date(right.updatedAt || right.createdAt || 0).getTime() - new Date(left.updatedAt || left.createdAt || 0).getTime()),
    [deployments]
  );
  const activeDeployments = activeDeploymentItems.length;
  const needsAttention = deployments.filter(item =>
    ["failed", "cleanup_required"].includes(item.status) ||
    (item.status === "blocked" &&
      !(item.provider === "kaggle" && ["kaggle_compute_quota", "superseded_by_newer_quota_request"].includes(String(item.stage || ""))))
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
        : capabilities?.betaBootstrapChecks?.length
          ? "Missing: " + capabilities.betaBootstrapChecks.filter(item => !item.configured).map(item => item.label).join(", ")
          : "The canonical genesis, commitment, signed manifest and release pins are not configured."
    },
    {
      id: "controller",
      label: "VPS provisioning",
      ready: capabilities?.provisioningEnabled === true,
      detail: capabilities?.provisioningEnabled
        ? "Permanent VM creation is enabled for supported VPS providers."
        : "Permanent VM provisioning is not enabled. Supported temporary runtimes can still run node deployments."
    }
  ];

  async function checkLaunch(provider: Provider) {
    setCheckingProvider(provider.id);
    setLaunchResult(null);
    setLaunchError("");
    try {
      if (provider.id === "daytona" || provider.id === "github-codespaces" || provider.id === "kaggle") {
        const endpoint = provider.id === "daytona"
          ? "/api/providers/daytona/sandboxes"
          : provider.id === "github-codespaces"
            ? "/api/providers/github-codespaces/codespaces"
            : null;
        let sandboxes: any[] = [];
        if (endpoint) {
          const response = await fetch(endpoint, {
            cache: "no-store",
            headers: { accept: "application/json" }
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data?.error || "The temporary runtime list could not be loaded.");
          const all = Array.isArray(data.sandboxes) ? data.sandboxes : [];
          sandboxes = provider.id === "github-codespaces"
            ? all.filter((item: any) =>
                String(item.repository || "").toLowerCase() === "evechain/node" &&
                String(item.branch || "").replace("refs/heads/", "") === "main"
              )
            : all.filter((item: any) => Boolean(item.id) && !["deleted", "deleting", "error"].includes(String(item.status || "").toLowerCase()));
        } else {
          sandboxes = [{ id: "kaggle-private-runner", name: "Private Kaggle script runner", status: "Create on deploy" }];
        }
        const selected = sandboxes.find((sandbox: any) => {
          const resourceId = String(sandbox.id || sandbox.name || "");
          return !deployments.some(item =>
            item.provider === provider.id &&
            (isDeploymentInProgress(item) || item.status === "ready") &&
            (provider.id === "github-codespaces"
              ? String(item.codespaceName || item.plan || "") === resourceId
              : String(item.providerResourceId || "") === resourceId)
          );
        }) || null;
        setSelectedRuntimeId(selected ? String(selected.id || selected.name || "") : "");
        setIdempotencyKey(crypto.randomUUID());
        setBillingAcknowledged(false);
        setLaunchResult({
          provider: provider.id,
          providerName: provider.name,
          providerVerified: true,
          checkedAt: new Date().toISOString(),
          runtimeKind: provider.id,
          sandboxes,
          runtimeWarning: provider.id === "daytona"
            ? "Daytona can run the real Core process inside a temporary Linux sandbox. The sandbox may pause or stop, and its HTTP preview does not guarantee inbound P2P TCP connectivity. Use a public VPS when reliable peer reachability matters."
            : provider.id === "github-codespaces"
              ? "GitHub Codespaces can build and run the real Core process, but it is temporary compute with a maximum 12-hour lifetime. Public port forwarding does not guarantee inbound P2P reachability."
              : "Kaggle creates a private script notebook to run the real Core process temporarily. Kaggle sessions can end automatically (up to 12 hours); it has no public inbound P2P or RPC listener."
        });
        await loadWorkspace(true);
        return;
      }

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
      setSelectedRuntimeId("");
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
    if (!launchResult?.provider || creatingDeployment) return;
    if (launchResult.runtimeKind) {
      if (!selectedRuntimeId) return;
      if (["daytona", "kaggle"].includes(launchResult.runtimeKind) && !billingAcknowledged) return;
    } else if (!selectedRegion || !selectedPlan || !billingAcknowledged) {
      return;
    }

    setCreatingDeployment(true);
    setLaunchError("");
    try {
      if (["daytona", "github-codespaces", "kaggle"].includes(launchResult.runtimeKind)) {
        const isDaytona = launchResult.runtimeKind === "daytona";
        const isCodespaces = launchResult.runtimeKind === "github-codespaces";
        const endpoint = isDaytona
          ? "/api/providers/daytona/node"
          : isCodespaces
            ? "/api/providers/github-codespaces/deploy"
            : "/api/providers/kaggle/node";
        const requestKey = idempotencyKey || crypto.randomUUID();
        setIdempotencyKey(requestKey);
        const body = isDaytona
          ? { sandboxId: selectedRuntimeId, acknowledgeUsageBilling: true, requestKey }
          : isCodespaces
            ? { codespaceName: selectedRuntimeId }
            : { acknowledgeUsageBilling: true, requestKey };
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(body),
          cache: "no-store"
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || "The temporary node deployment could not be started.");
        setLaunchResult(previous => ({
          ...(previous || {}),
          ...data,
          provider: data.provider || launchResult.provider,
          providerName: data.providerName || launchResult.providerName,
          job: data.job || data.activeJob || null,
          checkedAt: new Date().toISOString()
        }));
        setBillingAcknowledged(false);
        await loadWorkspace(true);
        return;
      }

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
      setLaunchError(cause instanceof Error ? cause.message : "The deployment could not be started.");
    } finally {
      setCreatingDeployment(false);
    }
  }


  const quotaWaiting = launchResult?.job?.provider === "kaggle" &&
    launchResult.job?.status === "blocked" &&
    launchResult.job?.stage === "kaggle_compute_quota";
  const launchResultError = quotaWaiting ? "" : String(launchResult?.error || "");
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

  const preflightContent = launchResult ? (
    <div className="grid gap-4" aria-live="polite">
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
          {launchResult.runtimeKind && Array.isArray(launchResult.sandboxes) ? (
            <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Choose a running environment</h3>
                <p className="mt-1 text-[10px] leading-5 text-slate-500 dark:text-slate-400">
                  {launchResult.runtimeKind === "daytona"
                    ? "Evechain will build Core inside this Linux sandbox and start the node process there."
                    : launchResult.runtimeKind === "github-codespaces"
                      ? "Evechain will use this selected Evechain/node Codespace. Other Codespaces can deploy separate nodes at the same time."
                      : "Evechain will create a new private script notebook in your Kaggle account and run the temporary Core process there."}
                </p>
              </div>
              {launchResult.sandboxes.length ? (
                <label className="grid gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {launchResult.runtimeKind === "daytona" ? "Daytona sandbox" : launchResult.runtimeKind === "github-codespaces" ? "GitHub Codespace" : "Kaggle runner"}
                  <select value={selectedRuntimeId} onChange={event => setSelectedRuntimeId(event.target.value)} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                    {launchResult.sandboxes.map((sandbox: any) => {
                      const resourceId = String(sandbox.id || sandbox.name || "");
                      const alreadyActive = deployments.some(item =>
                        item.provider === launchResult.runtimeKind &&
                        (isDeploymentInProgress(item) || item.status === "ready") &&
                        (launchResult.runtimeKind === "github-codespaces"
                          ? String(item.codespaceName || item.plan || "") === resourceId
                          : String(item.providerResourceId || "") === resourceId)
                      );
                      return (
                        <option key={resourceId} value={resourceId} disabled={alreadyActive}>
                          {(sandbox.displayName || sandbox.name || sandbox.id) + " · " + (alreadyActive ? "deployment active" : String(sandbox.status || "available"))}
                        </option>
                      );
                    })}
                  </select>
                  {!selectedRuntimeId ? (
                    <p className="text-[10px] font-medium leading-5 text-amber-700 dark:text-amber-300">
                      Every connected runtime of this type already has a node deployment. Start another sandbox or Codespace in the provider account, then refresh this list. Existing deployments will keep running independently.
                    </p>
                  ) : null}
                </label>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">No eligible runtime found</p>
                  <p className="mt-1 text-[10px] leading-5 text-slate-600 dark:text-slate-300">
                    {launchResult.runtimeKind === "daytona"
                      ? "Create a Linux sandbox in Daytona, then refresh this list."
                      : launchResult.runtimeKind === "github-codespaces"
                        ? "Create one Codespace from Evechain/node on main, then refresh this list."
                        : "Evechain will create this private notebook automatically when you deploy."}
                  </p>
                  <a href={launchResult.runtimeKind === "daytona" ? "https://app.daytona.io" : launchResult.runtimeKind === "github-codespaces" ? "https://github.com/codespaces" : "https://www.kaggle.com/code"} target="_blank" rel="noreferrer" className="mt-2 inline-flex text-[10px] font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300">Open provider <ExternalLink size={11}/></a>
                </div>
              )}
              {["daytona", "kaggle"].includes(launchResult.runtimeKind) ? (
                <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                  <input type="checkbox" checked={billingAcknowledged} onChange={event => setBillingAcknowledged(event.target.checked)} className="mt-1 size-4 shrink-0 accent-blue-700"/>
                  <span>{launchResult.runtimeKind === "daytona"
                    ? "I approve using this Daytona sandbox and understand its compute, storage and network usage may be billed by Daytona."
                    : "I approve creating and running a private Kaggle script notebook and understand Kaggle usage quotas and session limits apply."}</span>
                </label>
              ) : null}
              <button
                type="button"
                onClick={() => void createDeployment()}
                disabled={
                  !selectedRuntimeId ||
                  creatingDeployment ||
                  (["daytona", "kaggle"].includes(launchResult.runtimeKind) && !billingAcknowledged) ||
                  Boolean(launchResult.job && ["queued", "running", "ready", "blocked"].includes(String(launchResult.job.status)))
                }
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {creatingDeployment || (launchResult.job && ["queued", "running", "blocked"].includes(String(launchResult.job.status)))
                  ? <LoaderCircle size={14} className="animate-spin"/>
                  : <Zap size={14}/>}
                {creatingDeployment
                  ? "Starting node…"
                  : launchResult.job?.status === "blocked" && launchResult.job?.stage === "kaggle_compute_quota"
                    ? "Waiting for Kaggle compute"
                    : launchResult.job && ["queued", "running", "ready"].includes(String(launchResult.job.status))
                      ? launchResult.job.status === "ready" ? "Node is running" : "Deployment already active"
                      : "Deploy node on " + (launchResult.runtimeKind === "daytona" ? "Daytona" : launchResult.runtimeKind === "github-codespaces" ? "GitHub Codespaces" : "Kaggle Compute")}
              </button>
            </div>
          ) : null}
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
          {launchResult.job ? (
            <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Temporary deployment accepted</h3>
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">{String(launchResult.job.status || "queued").replaceAll("_", " ")}</span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">Deployment ID · {launchResult.job.id}</p>
              {launchResult.job.stage ? <p className="text-[10px] text-slate-600 dark:text-slate-300">Stage · {String(launchResult.job.stage).replaceAll("_", " ")}</p> : null}
              {launchResult.job.message ? <p className="text-xs leading-5 text-slate-700 dark:text-slate-200">{launchResult.job.message}</p> : null}
              {launchResult.job.manageSessionsUrl && launchResult.job.status === "blocked" && launchResult.job.stage === "kaggle_compute_quota" ? (
                <a
                  href={launchResult.job.manageSessionsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-2 justify-self-start rounded-lg border border-slate-200 px-3 text-[10px] font-semibold text-slate-700 underline-offset-2 transition hover:bg-slate-50 hover:underline dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ExternalLink size={12}/> Open Kaggle to stop an unused CPU session
                </a>
              ) : null}
              <button type="button" onClick={() => void loadWorkspace(true)} className="mt-1 inline-flex min-h-9 items-center gap-2 justify-self-start rounded-lg border border-slate-200 px-3 text-[10px] font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                <RefreshCw size={12}/> Refresh deployment status
              </button>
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
        
    </div>
  ) : null;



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
        status={
          creatingDeployment || checkingProvider
            ? "running"
            : launchError || launchResultError || error
              ? "error"
              : launchResult
                ? "preflight"
                : null
        }
        title={
          creatingDeployment
            ? "Creating your node server"
            : checkingProvider
              ? "Checking provider readiness"
              : launchError || launchResultError
                ? "Provider check needs attention"
                : launchResult
                  ? launchResult.job || launchResult.deployment
                    ? "Deployment started"
                    : (launchResult.providerName || launchResult.provider || "Provider") + " · Preflight result"
                  : "Live data unavailable"
        }
        message={
          creatingDeployment
            ? "I've sent the server request to your connected provider and I'm waiting for its response."
            : checkingProvider
              ? "I'm checking account access, available regions, machine plans and node launch requirements."
              : launchError || launchResultError || error
        }
        content={preflightContent}
        variant={launchResult ? "intelligence" : "standard"}
        onDismiss={() => {
          if (launchResult) {
            setLaunchResult(null);
            setError("");
          } else if (launchError) setLaunchError("");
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

      {activeDeploymentItems.length ? (
        <section className="mb-5 min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5" aria-label="Deployments in progress" aria-live="polite">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-slate-950 dark:text-white">Deployments in progress</h2>
              <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">Each node is tracked independently.</p>
            </div>
            <span className="inline-flex min-h-7 items-center rounded-full bg-blue-50 px-2.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
              {activeDeploymentItems.length} active
            </span>
          </div>
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            {activeDeploymentItems.map(item => {
              const progress = progressValue(item);
              const resourceLabel = item.codespaceName || item.plan || item.providerResourceId || item.region;
              const stageLabel = String(item.stage || item.status || "queued").replaceAll("_", " ");
              return (
                <Link
                  key={item.id}
                  href={"/deployments?deployment=" + encodeURIComponent(item.id)}
                  className="min-w-0 rounded-xl border border-slate-200 p-3.5 transition hover:border-blue-300 hover:bg-slate-50/70 dark:border-slate-700 dark:hover:border-slate-600 dark:hover:bg-slate-800/50"
                >
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-950 dark:text-white">{item.provider.replaceAll("-", " ")}</p>
                      <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400" title={resourceLabel || undefined}>{resourceLabel || "Node deployment"}</p>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold capitalize text-blue-700 dark:text-blue-300">{stageLabel}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-blue-600 transition-[width] duration-500" style={{ width: progress + "%" }}/>
                    </div>
                    <span className="w-9 shrink-0 text-right text-[10px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">{progress}%</span>
                  </div>
                  {item.message ? <p className="mt-2 line-clamp-2 text-[10px] leading-4 text-slate-500 dark:text-slate-400">{item.message}</p> : null}
                  <p className="mt-2 text-[9px] text-slate-400">Updated {timeLabel(item.updatedAt || item.createdAt)} · View deployment <ArrowUpRight className="inline" size={10}/></p>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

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

          {!loading && connectedProviders.length ? (
            <>
            {!connectedProviders.some(provider => provider.serverProvisioning === true || ["daytona", "github-codespaces", "kaggle"].includes(provider.id)) ? (
              <div className="mx-3 mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50 sm:mx-4">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Connect a compute provider</p>
                <p className="mt-1 text-[10px] leading-5 text-slate-600 dark:text-slate-300">Evechain supports public VPS deployments and compatible temporary Linux runtimes. Temporary providers carry uptime and networking limitations.</p>
                <Link href="/providers" className="mt-2 inline-flex min-h-8 items-center gap-1 text-[10px] font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300">Browse providers <ArrowRight size={12}/></Link>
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
                  {deployments.some(item => item.provider === provider.id && (isDeploymentInProgress(item) || item.status === "ready")) ? (
                    <p className="mt-1.5 text-[10px] font-medium text-blue-700 dark:text-blue-300">
                      {deployments.filter(item => item.provider === provider.id && isDeploymentInProgress(item)).length} in progress · {deployments.filter(item => item.provider === provider.id && item.status === "ready").length} live
                    </p>
                  ) : null}
                  {(provider.catalogMode === "notebooks" || provider.catalogMode === "sandboxes") ? (
                    <p className="mt-2 text-[10px] text-amber-700 dark:text-amber-300">
                      {provider.catalogMode === "notebooks" ? "Private notebook · max 12 hours" : provider.id === "github-codespaces" ? "Temporary compute · max 12 hours" : "Temporary Linux runtime · may pause"}
                    </p>
                  ) : null}
                  <div className="mt-3 grid grid-cols-[minmax(0,1fr)_40px] gap-2">
                    {(() => {
                      const temporaryRuntime = ["daytona", "github-codespaces", "kaggle"].includes(provider.id);
                      const runtimeAllowed = provider.serverProvisioning === true || temporaryRuntime;
                      const activeForProvider = deployments.filter(item =>
                        item.provider === provider.id && isDeploymentInProgress(item)
                      );
                      const liveForProvider = deployments.filter(item =>
                        item.provider === provider.id && item.status === "ready"
                      );
                      return (
                        <button
                          type="button"
                          onClick={() => void checkLaunch(provider)}
                          disabled={checkingProvider !== null || !runtimeAllowed}
                          className="inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-2.5 text-center text-[10px] font-semibold leading-tight text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 sm:text-[11px]"
                        >
                          {checkingProvider === provider.id
                            ? <LoaderCircle size={13} className="shrink-0 animate-spin"/>
                            : <Zap size={13} className="shrink-0"/>}
                          <span className="min-w-0">{checkingProvider === provider.id ? "Checking…" : !runtimeAllowed ? provider.catalogMode === "notebooks" ? "Notebook · no P2P host" : "Node runtime unavailable" : activeForProvider.length || liveForProvider.length ? "Deploy another" : "Deploy node on " + provider.name}</span>
                        </button>
                      );
                    })()}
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
            {capabilities?.betaBootstrapChecks?.some(item => !item.configured) ? (
              <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 dark:bg-amber-950/30">
                <p className="text-[10px] font-semibold text-amber-900 dark:text-amber-200">Trusted Beta inputs still required</p>
                <ul className="mt-1.5 grid gap-1">
                  {capabilities.betaBootstrapChecks.filter(item => !item.configured).map(item => (
                    <li key={item.key} className="break-words text-[10px] leading-4 text-amber-900 dark:text-amber-200">{item.label}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[9px] leading-4 text-amber-800 dark:text-amber-300">These values must come from the independent signer ceremony. A local lab network cannot unlock public Beta.</p>
                <Link href="https://github.com/Evechain/node/blob/main/docs/TRUSTED_BETA_BOOTSTRAP.md" target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[9px] font-semibold text-amber-900 underline underline-offset-2 dark:text-amber-200">Open the trusted Beta launch guide <ExternalLink size={10}/></Link>
              </div>
            ) : null}
            {capabilities?.reason ? (
              <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-[10px] leading-4 text-slate-600 dark:bg-slate-950 dark:text-slate-300">{capabilities.reason}</p>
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



      <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[9px] text-slate-400 dark:border-slate-800">
        <span>{updatedAt ? "Updated " + timeLabel(updatedAt) : "Waiting for live data"}</span>
        <span className="inline-flex items-center gap-1.5"><Activity size={11}/> Auto-refresh · 20s</span>
      </footer>
      </div>
    </>
  );
}
