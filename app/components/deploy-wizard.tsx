"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, ExternalLink, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import OperationOverlay from "./operation-overlay";
import EveIntelligenceInsight from "./eve-intelligence-insight";
import DaytonaSandboxManager from "./daytona-sandbox-manager";
import GitHubCodespacesManager from "./github-codespaces-manager";
import { recommendVpsPlan } from "../../lib/vps-recommendations.mjs";

type Provider = {
  id: string;
  name: string;
  accountInspection?: boolean;
  serverProvisioning?: boolean;
  credentialFormat?: "token" | "json";
  credentialHint?: string;
  documentationUrl?: string | null;
  catalogMode?: "plans" | "inventory" | "notebooks" | "sandboxes";
  connected?: boolean;
  connection?: { accountLabel?: string | null; connectedAt?: number; verifiedAt?: number } | null;
};

function formatMemory(plan: any) {
  if (plan.memoryMb) return Math.round(plan.memoryMb / 1024) + " GB RAM";
  if (plan.memoryGb) return plan.memoryGb + " GB RAM";
  return "RAM not listed";
}

function formatPlan(plan: any) {
  return [
    plan.vcpus ? plan.vcpus + " vCPU" : null,
    formatMemory(plan),
    plan.diskGb ? plan.diskGb + " GB disk" : null,
    plan.priceMonthly ? plan.priceMonthly + "/month" : null,
    plan.priceHourly ? plan.priceHourly + "/hour" : null
  ].filter(Boolean).join(" · ");
}

function DataRows({ items, kind }: { items: any[]; kind: "regions" | "plans" }) {
  if (!items?.length) return <p className="provider-table-empty">No {kind} returned by this provider.</p>;
  const recommendation = kind === "plans" ? recommendVpsPlan(items) : null;
  const displayItems = recommendation
    ? [...items].sort((left, right) => Number(right.id === recommendation.id) - Number(left.id === recommendation.id))
    : items;

  return (
    <div className="provider-data-table-wrap">
      {recommendation ? <p className="provider-table-note">Suggested plan · {recommendation.reason}</p> : null}
      <table className="provider-data-table">
        <thead>
          <tr>
            <th scope="col">{kind === "regions" ? "Region" : "Plan"}</th>
            <th scope="col">{kind === "regions" ? "Location ID" : "Resources"}</th>
          </tr>
        </thead>
        <tbody>
          {displayItems.map(item => (
            <tr key={item.id}>
              <th scope="row">
                <span className="provider-table-primary">{item.name}</span>
                {recommendation?.id === item.id ? <span className="provider-table-recommended">Suggested</span> : null}
              </th>
              <td>{kind === "regions" ? item.id : formatPlan(item)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProviderSetupSteps({ currentStep }: { currentStep: 1 | 2 | 3 | 4 }) {
  const steps = [
    { number: 1, title: "Provider", detail: "Choose a service" },
    { number: 2, title: "Authorize", detail: "Approve access" },
    { number: 3, title: "Verify", detail: "Check your account" }
  ];
  const completed = currentStep === 4;
  return (
    <nav className="provider-setup-steps" aria-label="Provider connection steps">
      {steps.map((step, index) => {
        const complete = completed || step.number < currentStep;
        const active = !completed && step.number === currentStep;
        return (
          <div key={step.number} className={"provider-setup-step" + (active ? " is-active" : "") + (complete ? " is-complete" : "")} aria-current={active ? "step" : undefined}>
            <span className="provider-setup-step-number">{complete ? <CheckCircle2 size={15}/> : step.number}</span>
            <span className="provider-setup-step-copy">
              <strong>{completed && step.number === 3 ? "Connected" : step.title}</strong>
              <small>{completed && step.number === 3 ? "Account verified" : step.detail}</small>
            </span>
            {index < steps.length - 1 ? <span className={"provider-setup-step-line" + (complete ? " is-complete" : "")} aria-hidden="true"/> : null}
          </div>
        );
      })}
    </nav>
  );
}

export default function DeployWizard() {
  const [selected, setSelected] = useState<Provider | null>(null);
  const [credentials, setCredentials] = useState("");
  const [daytonaApiVersion, setDaytonaApiVersion] = useState<"auto" | "v0" | "v2">("auto");
  const [daytonaOAuthFlow, setDaytonaOAuthFlow] = useState<any>(null);
  const [daytonaOAuthConnecting, setDaytonaOAuthConnecting] = useState(false);
  const [githubCodespacesConnecting, setGitHubCodespacesConnecting] = useState(false);
  const daytonaOAuthGeneration = useRef(0);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const [providerCheckIssue, setProviderCheckIssue] = useState("");
  const [loading, setLoading] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [canProvision, setCanProvision] = useState(false);
  const [editingCredential, setEditingCredential] = useState(false);
  const canRunNode = Boolean(canProvision && selected?.serverProvisioning);
  const setupStep: 1 | 2 | 3 | 4 = selected?.connected && !editingCredential ? 4 : selected ? 2 : 1;
  const computeType = selected?.catalogMode === "sandboxes"
    ? "Temporary sandbox"
    : selected?.catalogMode === "notebooks"
      ? "Notebook runtime"
      : selected?.catalogMode === "inventory"
        ? "Existing VPS inventory"
        : "Cloud account catalogue";
  const nodeCapability = canRunNode
    ? "VPS provisioning enabled"
    : selected?.serverProvisioning
      ? "Controller not ready"
      : "No VPS creation adapter";

  useEffect(() => {
    let active = true;
    const searchParams = new URLSearchParams(window.location.search);
    const requestedId = searchParams.get("provider");
    const connectionError = searchParams.get("connection_error");
    if (connectionError) {
      setError(connectionError);
      setProviderCheckIssue(connectionError);
      searchParams.delete("connection_error");
      const remainingQuery = searchParams.toString();
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + (remainingQuery ? "?" + remainingQuery : "") + window.location.hash
      );
    }
    async function load() {
      try {
        const [capsResponse, providerResponse] = await Promise.all([
          fetch("/api/deployment/capabilities", { cache: "no-store" }),
          fetch("/api/providers", { cache: "no-store" })
        ]);
        const [caps, providerData] = await Promise.all([capsResponse.json(), providerResponse.json()]);
        if (!providerResponse.ok) throw new Error(providerData.error || "The provider directory could not be loaded.");
        if (!active) return;
        setCanProvision(Boolean(caps?.provisioningEnabled));
        const available: Provider[] = Array.isArray(providerData.providers) ? providerData.providers : [];
        const requestedProvider = available.find(provider =>
          provider.id === requestedId && provider.accountInspection === true
        );
        const savedCodespaces = available.find(provider =>
          provider.id === "github-codespaces" && provider.connected === true
        );
        const selectedProvider = requestedProvider || savedCodespaces || null;
        setSelected(selectedProvider);
        setProviderCheckIssue(connectionError || "");
        if (selectedProvider?.connected) {
          const savedResponse = await fetch("/api/providers/" + encodeURIComponent(selectedProvider.id) + "/connection", { cache: "no-store" });
          const savedData = await savedResponse.json().catch(() => ({}));
          if (!savedResponse.ok) throw new Error(savedData.error || "The saved provider connection could not be restored.");
          if (active) {
            setResult(savedData);
            if (selectedProvider.id === "daytona") {
              setDaytonaApiVersion(savedData.apiVersion === "v2" ? "v2" : savedData.apiVersion === "v0" ? "v0" : "auto");
            }
          }
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "The provider directory could not be loaded.");
      } finally {
        if (active) setCatalogLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    return () => {
      daytonaOAuthGeneration.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!selected || window.location.hash !== "#provider-connection") return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("provider-connection")?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start"
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selected]);

  function resetConnection() {
    setSelected(null);
    setEditingCredential(false);
    daytonaOAuthGeneration.current += 1;
    setDaytonaOAuthFlow(null);
    setDaytonaOAuthConnecting(false);
    setCredentials("");
    setDaytonaApiVersion("auto");
    setResult(null);
    setProviderCheckIssue("");
    setError("");
  }

  async function connectDaytonaDirectly() {
    if (!selected || selected.id !== "daytona" || daytonaOAuthConnecting) return;
    const generation = ++daytonaOAuthGeneration.current;
    setDaytonaOAuthConnecting(true);
    setDaytonaOAuthFlow(null);
    setProviderCheckIssue("");
    setError("");
    try {
      const startResponse = await fetch("/api/providers/daytona/oauth/start", {
        method: "POST",
        headers: { accept: "application/json" },
        cache: "no-store"
      });
      const start = await startResponse.json().catch(() => ({}));
      if (daytonaOAuthGeneration.current !== generation) return;
      if (!startResponse.ok) throw new Error(start.error || "Daytona sign-in could not be started.");
      setDaytonaOAuthFlow(start);

      const deadline = Date.now() + Number(start.expiresIn || 600) * 1000;
      let intervalSeconds = Math.max(5, Number(start.intervalSeconds) || 5);
      while (Date.now() < deadline && daytonaOAuthGeneration.current === generation) {
        await new Promise(resolve => window.setTimeout(resolve, intervalSeconds * 1000));
        if (daytonaOAuthGeneration.current !== generation) return;
        const pollResponse = await fetch("/api/providers/daytona/oauth/poll", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ flowId: start.flowId }),
          cache: "no-store"
        });
        const poll = await pollResponse.json().catch(() => ({}));
        if (!pollResponse.ok) throw new Error(poll.error || "Daytona sign-in could not be completed.");
        if (poll.status === "pending") {
          intervalSeconds = Math.max(5, Number(poll.intervalSeconds) || intervalSeconds);
          continue;
        }
        if (poll.status !== "connected" || !poll.result) {
          throw new Error("Daytona returned an incomplete authorization result. Start again.");
        }
        setResult(poll.result);
        setProviderCheckIssue("");
        setDaytonaApiVersion("v2");
        setEditingCredential(false);
        setCredentials("");
        setDaytonaOAuthFlow(null);
        setSelected(previous => previous ? {
          ...previous,
          connected: true,
          connection: poll.result.connection || null
        } : previous);
        window.dispatchEvent(new Event("evechain-provider-connections-changed"));
        return;
      }
      if (daytonaOAuthGeneration.current === generation) {
        throw new Error("The Daytona sign-in code expired before approval. Start the connection again.");
      }
    } catch (cause) {
      if (daytonaOAuthGeneration.current === generation) {
        const detail = cause instanceof Error ? cause.message : "Daytona sign-in failed.";
        setProviderCheckIssue(detail);
        setError(detail);
        setDaytonaOAuthFlow(null);
      }
    } finally {
      if (daytonaOAuthGeneration.current === generation) {
        setDaytonaOAuthConnecting(false);
      }
    }
  }

  function cancelDaytonaDirectConnection() {
    daytonaOAuthGeneration.current += 1;
    setDaytonaOAuthFlow(null);
    setDaytonaOAuthConnecting(false);
  }

  function connectGitHubCodespaces() {
    if (!selected || selected.id !== "github-codespaces" || githubCodespacesConnecting) return;
    setGitHubCodespacesConnecting(true);
    setProviderCheckIssue("");
    setError("");
    // Use a top-level navigation to the server route. It sets the HttpOnly
    // OAuth state cookie and redirects to GitHub in the same browser flow.
    window.location.assign("/api/providers/github-codespaces/oauth/start");
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !credentials.trim()) return;
    setLoading(true);
    setError("");
    setProviderCheckIssue("");
    setResult(null);
    try {
      const response = await fetch("/api/providers/" + encodeURIComponent(selected.id) + "/inspect", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          credentials: credentials.trim(),
          ...(selected.id === "daytona" && daytonaApiVersion !== "auto" ? { apiVersion: daytonaApiVersion } : {})
        }),
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Provider account verification failed.");
      setResult(data);
      setProviderCheckIssue("");
      if (selected.id === "daytona") setDaytonaApiVersion(data.apiVersion === "v2" ? "v2" : "v0");
      setEditingCredential(false);
      setSelected(previous => previous ? { ...previous, connected: true, connection: data.connection || null } : previous);
      window.dispatchEvent(new Event("evechain-provider-connections-changed"));
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "Provider verification failed.";
      setProviderCheckIssue(detail);
      setError(detail);
    } finally {
      setCredentials("");
      setLoading(false);
    }
  }


  async function disconnectProvider() {
    if (!selected) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/providers/" + encodeURIComponent(selected.id) + "/connection", {
        method: "DELETE",
        headers: { accept: "application/json" },
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Provider disconnect failed.");
      setSelected(previous => previous ? { ...previous, connected: false, connection: null } : previous);
      setResult(null);
      setProviderCheckIssue("");
      window.dispatchEvent(new Event("evechain-provider-connections-changed"));
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "Provider disconnect failed.";
      setProviderCheckIssue(detail);
      setError(detail);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <OperationOverlay
        status={loading ? "running" : error ? "error" : null}
        title={loading
          ? selected?.connected && !editingCredential ? "Disconnecting provider" : "Verifying provider connection"
          : "Provider connection failed"}
        message={loading
          ? "I'm securely checking the provider account and updating your saved connection."
          : error}
        insightKind={selected ? "provider_check" : "error"}
        insightContext={selected ? { providerId: selected.id, stage: "provider-verification" } : undefined}
        onDismiss={() => setError("")}
      />
      {catalogLoading ? <p className="mb-4 inline-flex items-center gap-2 text-[11px] text-slate-500" role="status"><LoaderCircle size={13} className="animate-spin"/> Loading provider accounts and launch checks…</p> : null}
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section id="provider-connection" className="min-w-0 scroll-mt-24">
          {!selected ? <div className="border-y border-slate-200 px-4 py-9 sm:px-6">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Provider connection</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-950">Choose from the connected-provider directory.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Select a provider from the directory to open its connection form here. This page does not repeat the VPS showcase.</p>
            <Link href="/providers" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800">
              Browse supported providers <ArrowRight size={14}/>
            </Link>
          </div> : <>
            <ProviderSetupSteps currentStep={setupStep}/>
            <div className="border-b border-slate-100 px-4 py-6 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Provider account</p>
                  <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-950">{selected.connected ? selected.name + " is connected" : "Connect " + selected.name + " to Evechain"}</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">{selected.connected ? "Your provider authorization is saved and verified. Continue with the deployment workspace below; you do not need to verify this account again." : "Verify account access and retrieve the resources this provider exposes to your credentials."}</p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={resetConnection}>Choose another</Button>
              </div>
            </div>

            {selected.connected ? <div className="mx-4 my-5 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:mx-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-emerald-900">{selected.name} is connected to this Evechain account</p>
                <p className="mt-1 text-xs leading-5 text-emerald-800">Its verified credential is encrypted in your account vault and remains available throughout this workspace, including after you sign out and return.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="secondary" disabled={loading} onClick={() => { setEditingCredential(true); setError(""); setCredentials(""); }}>{editingCredential ? "Change credentials" : "Update credentials"}</Button>
                <Button type="button" size="sm" variant="secondary" disabled={loading} onClick={disconnectProvider}>{loading ? "Working…" : "Disconnect"}</Button>
              </div>
            </div> : null}
            {selected.connected ? <div className="mx-4 mb-5 rounded-xl border border-slate-200 bg-white p-4 sm:mx-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{canRunNode ? "Run a node on " + selected.name : selected.catalogMode === "sandboxes" ? selected.name + " sandbox connection" : selected.catalogMode === "notebooks" ? selected.name + " notebook connection" : selected.name + " provider connection"}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{canRunNode
                    ? "This provider has a real VM lifecycle adapter. Review the machine and billing details before creating a server."
                    : selected.catalogMode === "sandboxes"
                      ? selected.id === "github-codespaces"
                        ? "Connected for temporary GitHub Codespaces. GitHub enforces a 12-hour maximum lifetime, so this is not an always-on VPS or guaranteed public P2P host."
                        : "Connected for Daytona sandbox management. This runtime is not a public VPS host and does not provide the inbound P2P networking required by an always-on Evechain node."
                      : selected.catalogMode === "notebooks"
                        ? "Connected for notebook sessions only. Temporary notebook runtimes are not persistent public VPS hosts for Evechain nodes."
                        : "Your account is connected, but this provider does not yet have the real VM lifecycle support required to host an Evechain node."}</p>
                </div>
                {canRunNode
                  ? <Link href={"/deployments?provider=" + encodeURIComponent(selected.id)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white transition hover:bg-blue-800">
                      Run a node on {selected.name} <ExternalLink size={13}/>
                    </Link>
                  : selected.id === "github-codespaces"
                    ? <a href="#github-codespaces-title" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-950 px-3 text-xs font-semibold text-white transition hover:bg-slate-800">
                        Choose a Codespace and deploy <ArrowRight size={13}/>
                      </a>
                    : <Link href="/providers" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50">
                        Browse VPS hosts <ExternalLink size={13}/>
                      </Link>}
              </div>
              {!canRunNode && selected.catalogMode !== "sandboxes" && selected.catalogMode !== "notebooks" ? <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] leading-5 text-slate-500">No server will be created and no provider charges will be incurred from this connection check.</p> : null}
            </div> : null}
            {selected.connected && selected.id === "kaggle" ? <p className="mx-4 mb-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600 sm:mx-6">Kaggle provides temporary notebook sessions, not a persistent VPS. You can run or inspect notebook sessions here, but it cannot host a continuously running Evechain RPC node.</p> : null}
            <div hidden={Boolean(selected.connected) && !editingCredential} className="px-4 py-6 sm:px-6">
              <div className="provider-authorization-note">
                <LockKeyhole size={16} className="shrink-0"/>
                <div className="min-w-0">
                  <p>{selected.credentialFormat === "json" ? "Use the provider credential bundle shown below." : "Use a scoped API token. Never enter your account password."} Verified credentials are encrypted in your Evechain account.</p>
                  {selected.documentationUrl ? <a
                    href={selected.id === "daytona" && (credentials.trimStart().startsWith("dtn_") || daytonaApiVersion === "v2")
                      ? "https://www.daytona.com/docs/api-keys"
                      : selected.documentationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
                  >{selected.id === "daytona" ? "Daytona API key documentation" : "Provider API documentation"} <ExternalLink size={12}/></a> : null}
                </div>
              </div>

              {selected.id === "github-codespaces" ? (
                <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-950">Connect your GitHub account</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">Authorize Evechain to list and manage Codespaces in your GitHub account. GitHub will ask you to approve the Codespaces permission.</p>
                    </div>
                    <Button type="button" disabled={githubCodespacesConnecting || loading} onClick={() => void connectGitHubCodespaces()}>
                      {githubCodespacesConnecting ? "Opening GitHub…" : "Connect with GitHub"}
                    </Button>
                  </div>
                  <p className="mt-3 text-[10px] leading-5 text-slate-500">Evechain stores the OAuth credential encrypted in your account vault. You can disconnect it at any time.</p>
                </div>
              ) : null}

              {selected.id === "daytona" ? (
                <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-950">Connect directly to Daytona</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">Sign in to Daytona in your browser. Evechain uses short-lived, project-scoped tokens from your session; it does not create a permanent project API key.</p>
                    </div>
                    <Button
                      type="button"
                      disabled={daytonaOAuthConnecting || loading}
                      onClick={() => void connectDaytonaDirectly()}
                    >
                      {daytonaOAuthFlow ? "Waiting for approval…" : daytonaOAuthConnecting ? "Starting sign-in…" : "Connect with Daytona"}
                    </Button>
                  </div>
                  {daytonaOAuthFlow ? (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4" aria-live="polite">
                      <p className="text-xs font-semibold text-slate-900">Approve this connection in Daytona</p>
                      <a
                        href={daytonaOAuthFlow.verificationUriComplete || daytonaOAuthFlow.verificationUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-blue-700 underline underline-offset-4"
                      >
                        Open Daytona authorization <ExternalLink size={14}/>
                      </a>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">One-time code</p>
                          <p className="mt-1 font-mono text-xl font-semibold tracking-[0.16em] text-slate-950">{daytonaOAuthFlow.userCode}</p>
                        </div>
                        <Button type="button" variant="secondary" size="sm" onClick={cancelDaytonaDirectConnection}>Cancel</Button>
                      </div>
                      <p className="mt-3 text-[11px] leading-5 text-slate-500">Keep this page open. Evechain checks for approval and connects your selected Daytona project automatically. The code expires in about {Math.ceil(Number(daytonaOAuthFlow.expiresIn || 600) / 60)} minutes.</p>
                    </div>
                  ) : null}
                  <p className="mt-3 text-[11px] leading-5 text-slate-500">This uses Daytona's official OAuth device authorization. Your Daytona password is never entered into Evechain.</p>
                </div>
              ) : null}
              <form className="grid gap-4" onSubmit={verify}>
                {selected.id === "daytona" ? (
                  <div className="grid gap-2">
                    <label htmlFor="daytona-api-version" className="text-xs font-semibold text-slate-700">Daytona API generation</label>
                    <select
                      id="daytona-api-version"
                      value={daytonaApiVersion}
                      onChange={event => {
                        const version = event.target.value;
                        setDaytonaApiVersion(version === "v0" || version === "v2" ? version : "auto");
                      }}
                      className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                    >
                      <option value="auto">Automatic · detect from key (recommended)</option>
                      <option value="v0">Daytona v0 compatibility · project key must be enabled for v0</option>
                      <option value="v2">Daytona v2 · Project API key</option>
                    </select>
                    <p className="text-[11px] leading-5 text-slate-500">
                      Automatic mode routes dtn_ project keys to https://api.daytona.com and legacy organization keys to https://app.daytona.io/api. Select v0 only when the project key was created with “Also allow this key on Daytona v0” enabled. Evechain stores the verified generation with your encrypted connection.
                    </p>
                  </div>
                ) : null}
                <div className="grid gap-2">
                  <label htmlFor="provider-credentials" className="text-xs font-semibold text-slate-700">{selected.id === "daytona" ? "Alternative: connect with a project API key" : selected.credentialFormat === "json" ? "JSON credentials" : "API token"}</label>
                  {selected.credentialFormat === "json" ? <textarea
                    id="provider-credentials"
                    rows={7}
                    maxLength={16384}
                    required
                    value={credentials}
                    onChange={event => setCredentials(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    className="min-h-40 w-full resize-y rounded-xl border border-slate-200 bg-white px-4 py-3 font-mono text-xs leading-5 text-slate-950 outline-none placeholder:text-slate-400 hover:outline-none focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    placeholder={'Paste the provider JSON credential bundle here'}
                  /> : <input
                    id="provider-credentials"
                    type="password"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    minLength={12}
                    maxLength={16384}
                    required
                    value={credentials}
                    onChange={event => {
                      const value = event.target.value;
                      setCredentials(value);
                      // Automatic mode lets the server inspect the normalized token.
                      // Do not infer protocol from raw input before leading whitespace
                      // has been normalized by the credential parser.
                    }}
                    className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-950 outline-none placeholder:text-slate-400 hover:outline-none focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    placeholder="Paste your provider API token"
                  />}
                  <div className="provider-credential-scope">
                    <span>REQUIRED ACCESS</span>
                    <p>{selected.credentialHint || "Use a scoped credential with the minimum permissions needed for account and resource inspection."}</p>
                  </div>
                  <p className="provider-credential-privacy">The input clears after verification. Evechain retains only an encrypted account-scoped credential.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button type="submit" disabled={loading || !credentials.trim()}>{loading ? "Verifying…" : "Verify connection"}</Button>
                  <Button type="button" variant="secondary" onClick={() => {
                    if (selected.connected) {
                      setEditingCredential(false);
                      setCredentials("");
                      setError("");
                    } else resetConnection();
                  }}>Cancel</Button>
                </div>
              </form>
            </div>
          </>}

          {result ? <section className="border-t border-slate-100 px-4 py-6 sm:px-6" aria-live="polite">
            <div className="flex flex-wrap items-center gap-3">
              <CheckCircle2 size={20} className="text-emerald-600"/>
              <h3 className="text-lg font-semibold text-slate-950">{result.name} connection verified</h3>
              <Badge tone="success">Verified</Badge>
            </div>
            <p className="mt-2 text-sm text-slate-500">{result.account?.project ? result.account.project + " · " + (result.account.account || "Daytona organization") : result.account?.email || result.account?.account || result.account?.project || result.account?.username || "Provider account authorized"}. The verified credential is encrypted and saved to your Evechain account.</p>
            {result.apiVersion === "v2" ? (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                {result.authMethod === "daytona-oauth" ? (
                  <>
                    <p className="text-xs font-semibold text-slate-800">Daytona sign-in connected</p>
                    <p className="mt-1 text-[11px] leading-5 text-slate-600">Project {result.account?.project || "—"} · Short-lived project token</p>
                    <p className="mt-1 text-[10px] leading-5 text-slate-500">Your Daytona user permissions apply. Evechain refreshes the session and exchanges a new short-lived token when needed. No permanent project API key is stored.</p>
                    {result.introspectionWarning ? <p className="mt-2 text-[11px] leading-5 text-slate-500">{result.introspectionWarning}</p> : null}
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-slate-800">Daytona v2 project key verified</p>
                    <p className="mt-1 text-[11px] leading-5 text-slate-600">
                      Project {result.account?.project || "—"} · Key {result.keyPrefix || "dtn_…"}{result.keySuffix ? "…" + result.keySuffix : ""}
                    </p>
                    <p className="mt-1 break-words text-[10px] leading-5 text-slate-500">
                      Permissions: {result.introspectionUnavailable
                        ? "Metadata endpoint unavailable; Evechain checks each operation directly."
                        : (result.projectPermissions || []).join(", ") || "None reported"}
                    </p>
                    {result.introspectionWarning ? <p className="mt-2 text-[11px] leading-5 text-amber-800">{result.introspectionWarning}</p> : null}
                    {result.keyExpiresAt ? <p className="mt-1 text-[10px] text-slate-500">Expires {new Date(result.keyExpiresAt).toLocaleString()}</p> : <p className="mt-1 text-[10px] text-slate-500">No expiry reported</p>}
                  </>
                )}
              </div>
            ) : null}
            <div className="provider-verification-facts" aria-label="Provider verification summary">
              <div><span>Account access</span><strong>Verified</strong></div>
              <div><span>Compute mode</span><strong>{result.catalogMode === "inventory" ? "Inventory" : result.catalogMode === "sandboxes" ? "Sandbox" : result.catalogMode === "notebooks" ? "Notebook" : "Plans"}</strong></div>
              <div><span>Available regions</span><strong>{result.regions?.length ?? result.snapshots?.reduce((sum: number, item: any) => sum + (item.regions?.length || 0), 0) ?? 0}</strong></div>
              <div><span>VPS creation</span><strong>{canRunNode ? "Enabled" : "Not enabled"}</strong></div>
            </div>
            {result.catalogMode === "inventory" ? <p className="mt-3 text-xs leading-5 text-slate-600">This adapter reads VPS instances that already exist. It does not create new servers.</p> : null}
            {result.catalogMode === "sandboxes" ? selected.id === "github-codespaces"
              ? <GitHubCodespacesManager initialCodespaces={result.sandboxes || []} initialWarning={result.catalogWarning || null}/>
              : <DaytonaSandboxManager initialSandboxes={result.sandboxes || []} initialSnapshots={result.snapshots || []} apiVersion={result.apiVersion || "v0"} sandboxCatalogError={result.sandboxCatalogError || null} imageCatalogError={result.imageCatalogError || null} canCreateSandbox={result.canCreateSandbox} canDeleteSandbox={result.canDeleteSandbox}/>
              : result.catalogMode === "notebooks" ? <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-semibold text-slate-900">Kaggle account connected</p>
              <p className="mt-1 text-xs leading-6 text-slate-600">Kaggle provides temporary notebook sessions, not a persistent VPS. Evechain will keep this account connection available in your workspace, but it cannot host a continuously running RPC node. To deploy an Evechain node, connect a VPS provider that supports persistent Linux servers.</p>
              <Link href="/providers" className="mt-3 inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Browse VPS providers <ExternalLink size={12}/></Link>
            </div> : <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div><h4 className="text-sm font-semibold text-slate-900">Available regions</h4><DataRows items={result.regions || []} kind="regions"/></div>
              <div><h4 className="text-sm font-semibold text-slate-900">{result.catalogMode === "inventory" ? "Existing VPS inventory" : "Available VPS plans"}</h4><DataRows items={result.plans || []} kind="plans"/></div>
            </div>}
          </section> : null}
        </section>

        <aside className="min-w-0 space-y-4">
          {selected ? (
            <EveIntelligenceInsight
              kind={providerCheckIssue ? "provider_check" : "provider_setup"}
              title={providerCheckIssue
                ? selected.name + " connection needs attention"
                : selected.connected
                  ? selected.name + " is connected"
                  : "Connect " + selected.name + " to Evechain"}
              message={providerCheckIssue || (selected.connected
                ? "Your provider authorization is already verified. Continue with the active Codespace deployment below; you do not need to verify this account again."
                : selected.credentialHint || "Follow the steps to authorize and verify this provider.")}
              page="/deploy"
              context={{
                providerId: selected.id,
                stage: providerCheckIssue ? "failed" : selected.connected ? "connected" : "setup"
              }}
              compact
            />
          ) : null}

          {selected ? (
            <section className="provider-summary-card">
              <header>
                <h3>Connection summary</h3>
                <span>{selected.connected ? "ACCOUNT CONNECTED" : "SETUP REQUIRED"}</span>
              </header>
              <dl className="provider-summary-grid">
                <div><dt>Connection</dt><dd>{selected.connected ? "Verified account" : "Not connected"}</dd></div>
                <div><dt>Compute access</dt><dd>{computeType}</dd></div>
                <div><dt>Node hosting</dt><dd>{nodeCapability}</dd></div>
                <div><dt>Credential</dt><dd>{selected.id === "daytona" ? "OAuth or project key" : selected.id === "github-codespaces" ? "GitHub OAuth" : selected.credentialFormat === "json" ? "JSON bundle" : "API token"}</dd></div>
              </dl>
              <p className="provider-summary-note">
                {selected.id === "github-codespaces"
                  ? "GitHub controls Codespaces billing and the 12-hour maximum active lifetime. It is a development environment, not persistent VPS hosting."
                  : selected.id === "daytona"
                    ? "Daytona bills compute to your project. Inactivity auto-pause and reserved storage costs still apply."
                    : selected.id === "kaggle"
                      ? "Kaggle notebooks are temporary runtimes and cannot host an always-on node."
                      : "The provider bills your account directly for any resources you create. Verification alone creates no server or charge."}
              </p>
              {selected.documentationUrl ? <a className="provider-summary-link" href={selected.documentationUrl} target="_blank" rel="noopener noreferrer">Provider documentation <ExternalLink size={12}/></a> : null}
              <Link href="/guide" className="provider-summary-link">Evechain setup guide <ArrowRight size={12}/></Link>
            </section>
          ) : (
            <section className="provider-summary-card">
              <header><h3>What happens next</h3><span>3 STEPS</span></header>
              <ol className="provider-next-list">
                <li><strong>Select</strong><span>Choose a supported VPS or compute provider.</span></li>
                <li><strong>Authorize</strong><span>Approve access or provide a scoped token.</span></li>
                <li><strong>Verify</strong><span>Evechain checks the account and available resources.</span></li>
              </ol>
              <p className="provider-summary-note">Connecting an account does not create a server or start a node.</p>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
