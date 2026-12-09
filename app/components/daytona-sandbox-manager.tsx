"use client";

import { useEffect, useState } from "react";
import OperationOverlay from "./operation-overlay";
import {
  AlertTriangle, ExternalLink, HardDrive, LoaderCircle,
  Pause, Play, Plus, RefreshCw, Server, Square, Trash2
} from "lucide-react";

type DaytonaSandbox = {
  id: string;
  name: string;
  status: string;
  snapshot?: string | null;
  sandboxClass?: string | null;
  region?: string | null;
  cpu?: number | string | null;
  vcpus?: number | string | null;
  memory?: number | string | null;
  disk?: number | string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

type DaytonaRegion = { id: string; name: string };

type DaytonaSnapshot = {
  id: string;
  snapshot: string;
  name: string;
  state: string;
  sandboxClass: string;
  regionIds: string[];
  regions: DaytonaRegion[];
  cpu?: number | null;
  memoryGb?: number | null;
  diskGb?: number | null;
  errorReason?: string | null;
};

function statusLabel(status: string) {
  return String(status || "unknown").replaceAll("_", " ").replace(/^./, value => value.toUpperCase());
}

function sandboxState(status: string) {
  return String(status || "").toLowerCase();
}

export default function DaytonaSandboxManager({
  initialSandboxes = [],
  initialSnapshots = [],
  apiVersion = "v0",
  sandboxCatalogError = null,
  imageCatalogError = null,
  canCreateSandbox,
  canDeleteSandbox
}: {
  initialSandboxes?: DaytonaSandbox[];
  initialSnapshots?: DaytonaSnapshot[];
  apiVersion?: "v0" | "v2";
  sandboxCatalogError?: string | null;
  imageCatalogError?: string | null;
  canCreateSandbox?: boolean | null;
  canDeleteSandbox?: boolean | null;
}) {
  const [sandboxes, setSandboxes] = useState<DaytonaSandbox[]>(initialSandboxes);
  const [snapshots, setSnapshots] = useState<DaytonaSnapshot[]>(initialSnapshots);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState(initialSnapshots[0]?.id || "");
  const [targetRegion, setTargetRegion] = useState(initialSnapshots[0]?.regions?.[0]?.id || "");
  const [acknowledgeUsage, setAcknowledgeUsage] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setSandboxes(initialSandboxes);
    setSnapshots(initialSnapshots);
    setSelectedSnapshotId(current => initialSnapshots.some(item => item.id === current) ? current : initialSnapshots[0]?.id || "");
    setTargetRegion(current => {
      const selected = initialSnapshots.find(item => item.id === selectedSnapshotId) || initialSnapshots[0];
      return selected?.regions?.some(region => region.id === current) ? current : selected?.regions?.[0]?.id || "";
    });
  }, [initialSandboxes, initialSnapshots]);

  async function refresh() {
    setBusy("refresh");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/daytona/sandboxes", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Daytona sandbox list could not be refreshed.");
      const nextSnapshots: DaytonaSnapshot[] = Array.isArray(data.snapshots) ? data.snapshots : [];
      setSandboxes(Array.isArray(data.sandboxes) ? data.sandboxes : []);
      setSnapshots(nextSnapshots);
      setSelectedSnapshotId(current => nextSnapshots.some(item => item.id === current) ? current : nextSnapshots[0]?.id || "");
      const active = nextSnapshots.find(item => item.id === selectedSnapshotId) || nextSnapshots[0];
      setTargetRegion(current => active?.regions?.some(region => region.id === current) ? current : active?.regions?.[0]?.id || "");
      setNotice(nextSnapshots.length
        ? apiVersion === "v2" ? "Daytona v2 sandbox inventory and Linux image availability refreshed." : "Daytona VM inventory and regional snapshot availability refreshed."
        : apiVersion === "v2" ? "Daytona returned no ready Linux images available to this project." : "Daytona returned no active Linux VM snapshots for the regions available to this organization.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daytona compute inventory could not be refreshed.");
    } finally {
      setBusy("");
    }
  }

  async function act(
    action: "createSandbox" | "sandboxStatus" | "startSandbox" | "resumeSandbox" | "pauseSandbox" | "stopSandbox" | "deleteSandbox",
    sandbox?: DaytonaSandbox
  ) {
    if (action === "createSandbox" && !acknowledgeUsage) {
      setError("Confirm the Daytona credit and billing terms before creating compute.");
      return;
    }
    if (action === "deleteSandbox" && (!sandbox || !window.confirm("Permanently delete " + sandbox.name + "? Its sandbox filesystem and data will be removed by Daytona."))) {
      return;
    }

    const key = action === "createSandbox" ? "create" : action + ":" + (sandbox?.id || "");
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/daytona/sandboxes", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          action,
          sandboxId: sandbox?.id,
          snapshot: action === "createSandbox" ? selectedSnapshot?.snapshot : undefined,
          target: action === "createSandbox" ? targetRegion : undefined,
          acknowledgeUsageBilling: action === "createSandbox" && acknowledgeUsage,
          confirmDelete: action === "deleteSandbox"
        }),
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Daytona sandbox operation failed.");

      const result = data.result;
      if (action === "createSandbox" && result?.sandbox?.id) {
        setSandboxes(current => [result.sandbox, ...current.filter(item => item.id !== result.sandbox.id)]);
        setAcknowledgeUsage(false);
        setNotice(apiVersion === "v2"
          ? "I've created your persistent Linux sandbox. Evechain Core and the Beta node runtime are not installed automatically."
          : "I've created your Linux VM. Evechain Core and the Beta node runtime are not installed automatically.");
      } else if (action === "deleteSandbox" && result?.deleted) {
        setSandboxes(current => current.filter(item => item.id !== result.id));
        setNotice(apiVersion === "v2" ? "I've deleted the Daytona sandbox." : "I've deleted the Daytona VM.");
      } else if (result?.id) {
        setSandboxes(current => [result, ...current.filter(item => item.id !== result.id)]);
        const messages: Record<string, string> = {
          sandboxStatus: apiVersion === "v2" ? "I've refreshed the Daytona sandbox status." : "I've refreshed the Daytona VM status.",
          startSandbox: apiVersion === "v2" ? "I've sent the request to start your Daytona sandbox." : "I've sent the request to start your Daytona VM.",
          resumeSandbox: apiVersion === "v2" ? "I've resumed your Daytona sandbox." : "I've resumed your Daytona VM.",
          pauseSandbox: apiVersion === "v2" ? "I've paused your Daytona sandbox. Its memory and filesystem state are preserved." : "I've paused your Daytona VM. Its memory and filesystem state are preserved.",
          stopSandbox: apiVersion === "v2" ? "I've stopped your Daytona sandbox. Its filesystem is preserved; memory state is cleared." : "I've stopped your Daytona VM. Its filesystem is preserved; memory state is cleared."
        };
        setNotice(messages[action] || "I've completed the Daytona VM operation.");
      } else {
        await refresh();
        setNotice("I've completed the Daytona operation.");
      }
      window.dispatchEvent(new Event("evechain-provider-connections-changed"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daytona sandbox operation failed.");
    } finally {
      setBusy("");
    }
  }

  const selectedSnapshot = snapshots.find(item => item.id === selectedSnapshotId) || snapshots[0];
  const availableRegions = selectedSnapshot?.regions || [];
  const selectedRegion = availableRegions.find(item => item.id === targetRegion) || availableRegions[0];
  const catalogErrors = [
    sandboxCatalogError ? "Sandbox inventory: " + sandboxCatalogError : "",
    imageCatalogError ? "Image catalogue: " + imageCatalogError : ""
  ].filter(Boolean).join("\n");
  const busyAction = busy.split(":")[0];
  const operationTitle = busyAction === "refresh"
    ? "Refreshing compute inventory"
    : busyAction === "create"
      ? apiVersion === "v2" ? "Creating Linux sandbox" : "Creating Linux VM"
      : ({
          sandboxStatus: "Checking compute status",
          startSandbox: "Starting Linux compute",
          resumeSandbox: "Resuming Linux compute",
          pauseSandbox: "Pausing Linux compute",
          stopSandbox: "Stopping Linux compute",
          deleteSandbox: "Deleting Linux compute"
        } as Record<string, string>)[busyAction] || "Updating Daytona compute";

  return (
    <>
      <OperationOverlay
        status={busy ? "running" : error || catalogErrors ? "error" : notice ? "success" : null}
        title={busy ? operationTitle : error || catalogErrors ? "Daytona operation needs attention" : "Daytona operation complete"}
        message={busy
          ? "I'm carrying out this request using your connected Daytona project."
          : error || catalogErrors || notice}
        onDismiss={() => {
          setError("");
          setNotice("");
        }}
      />
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="daytona-sandboxes-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.15em] text-blue-700">Daytona compute</p>
          <h4 id="daytona-sandboxes-title" className="mt-1 text-base font-semibold text-slate-950">{apiVersion === "v2" ? "Persistent Linux sandboxes" : "Persistent Linux VMs"}</h4>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">{apiVersion === "v2" ? "Create a persistent Linux sandbox from a ready Daytona v2 image for shell access, dependency installation, repository builds and development workloads." : "Create an actual Linux VM from Daytona's published VM snapshots for shell access, dependency installation, repository builds and development workloads."}</p>
        </div>
        <a href="https://app.daytona.com" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-blue-700">Daytona dashboard <ExternalLink size={12}/></a>
      </div>

      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
        <p className="flex items-center gap-2 text-xs font-semibold text-amber-950"><AlertTriangle size={14}/> Credits, pause and billing</p>
        <p className="mt-1 text-[11px] leading-5 text-amber-900">Daytona advertises $200 in free compute for new accounts and a no-card-required free trial. This is a one-time credit, not a monthly allowance. Evechain sets a 60-minute inactivity auto-pause on each Linux VM: Pause preserves memory and filesystem state, Resume restores it. Stop preserves disk but clears memory. Running VMs are billed for vCPU, RAM and disk; paused/stopped VMs are not billed for vCPU/RAM, but reserved disk remains billable. Attached volumes may be billed separately. Usage after available credits may be billed.</p>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-xs font-semibold text-slate-800">{apiVersion === "v2" ? "Available Linux boot image" : "Available Linux VM snapshot"}</span>
          <select
            value={selectedSnapshotId}
            onChange={event => {
              const next = snapshots.find(item => item.id === event.target.value);
              setSelectedSnapshotId(event.target.value);
              setTargetRegion(next?.regions?.[0]?.id || "");
            }}
            disabled={Boolean(busy) || snapshots.length === 0}
            className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
          >
            {snapshots.map(item => <option key={item.id} value={item.id}>{item.name} · {item.snapshot}</option>)}
          </select>
          {selectedSnapshot ? <span className="text-[10px] text-slate-500">{apiVersion === "v2" ? "Daytona allocates resources according to your project defaults and available quota." : (selectedSnapshot.cpu ?? "—") + " vCPU · " + (selectedSnapshot.memoryGb ?? "—") + " GiB RAM · " + (selectedSnapshot.diskGb ?? "—") + " GiB disk"}</span> : null}
        </label>
        <label className="grid gap-1.5">
          <span className="text-xs font-semibold text-slate-800">{apiVersion === "v2" ? "Region for this image" : "Region for this snapshot"}</span>
          <select
            value={selectedRegion?.id || ""}
            onChange={event => setTargetRegion(event.target.value)}
            disabled={Boolean(busy) || availableRegions.length === 0}
            className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
          >
            {availableRegions.map(region => <option key={region.id} value={region.id}>{region.name} ({region.id})</option>)}
          </select>
          <span className="text-[10px] text-slate-500">{apiVersion === "v2" ? "Only regions advertised for this image by Daytona are selectable." : "Only regions Daytona reports for the selected VM snapshot are selectable."}</span>
        </label>
        <div className="sm:col-span-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] leading-5 text-slate-500">
            {snapshots.length
              ? "Evechain will create the selected snapshot in " + (selectedRegion?.name || selectedRegion?.id || "the selected region") + "."
              : apiVersion === "v2"
                ? "No ready Linux image is currently available in the connected Daytona project."
                : "No active Linux VM snapshot is currently available in your Daytona organization's listed regions."}
          </p>
          <button type="button" disabled={Boolean(busy) || !acknowledgeUsage || !selectedSnapshot || !selectedRegion || canCreateSandbox === false} onClick={() => void act("createSandbox")} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "create" ? <LoaderCircle size={14} className="animate-spin"/> : <Plus size={14}/>}
            {busy === "create"
              ? apiVersion === "v2" ? "Creating Linux sandbox…" : "Creating Linux VM…"
              : apiVersion === "v2" ? "Create persistent Linux sandbox" : "Create persistent Linux VM"}
          </button>
        </div>
      </div>
      {snapshots.length === 0 ? <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-3 text-[11px] leading-5 text-amber-900">
        {apiVersion === "v2"
          ? <>Daytona v2 did not return a ready Linux image this project can use. In the Daytona project, confirm that a platform Linux image is available and grant this key <strong>read:images</strong>. Check the <a className="font-semibold underline" href="https://app.daytona.com" target="_blank" rel="noreferrer">Daytona dashboard</a>.</>
          : <>Daytona is not reporting an active Linux VM snapshot in a region where this organization has Linux VM sandbox-class quota. Check the <a className="font-semibold underline" href="https://app.daytona.io" target="_blank" rel="noreferrer">Daytona dashboard</a> under Snapshots and Limits. Linux VM quota is separate from container quota; Evechain will not retry with an unavailable snapshot or guess a region.</>}
      </div> : null}
      <label className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-slate-600">
        <input type="checkbox" checked={acknowledgeUsage} onChange={event => setAcknowledgeUsage(event.target.checked)} disabled={Boolean(busy)} className="mt-1 size-4 rounded border-slate-300"/>
        I understand Daytona's credit is one-time, Evechain configures auto-pause after 60 minutes of inactivity, and usage beyond available credits can incur charges in my Daytona organization.
      </label>

      <div className="mt-6 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div><h5 className="text-sm font-semibold text-slate-900">Your Daytona Linux VMs</h5><p className="mt-1 text-[10px] text-slate-500">Managed directly in your connected Daytona organization</p></div>
          <button type="button" onClick={() => void refresh()} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[10px] font-semibold text-slate-700 disabled:opacity-50">
            <RefreshCw size={12} className={busy === "refresh" ? "animate-spin" : ""}/> Refresh
          </button>
        </div>
        {sandboxes.length ? <div className="mt-3 divide-y divide-slate-100">
          {sandboxes.map(sandbox => {
            const state = sandboxState(sandbox.status);
            const running = ["running", "started"].includes(state);
            const starting = ["starting", "pending", "queued", "creating", "stopping", "pausing", "resuming"].includes(state);
            const paused = state === "paused";
            const stopped = state === "stopped";
            return <article key={sandbox.id} className="py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Server size={16}/></span>
                  <div className="min-w-0">
                    <p className="break-all text-xs font-semibold text-slate-900">{sandbox.name}</p>
                    <p className="mt-1 break-all text-[10px] text-slate-500">{sandbox.id}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                      <span className={running ? "font-semibold text-emerald-700" : "font-semibold text-slate-600"}>{statusLabel(sandbox.status)}</span>
                      {sandbox.snapshot ? <span>· {sandbox.snapshot}</span> : null}
                      {sandbox.region ? <span>· {sandbox.region}</span> : null}
                      {sandbox.vcpus ? <span>· {sandbox.vcpus} vCPU</span> : null}
                      {sandbox.memory ? <span>· {sandbox.memory} GiB RAM</span> : null}
                      {sandbox.disk ? <span>· {sandbox.disk} GiB disk</span> : null}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <button type="button" onClick={() => void act("sandboxStatus", sandbox)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-50">Check</button>
                  {running ? (
                    <>
                      <button type="button" onClick={() => void act("pauseSandbox", sandbox)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-50"><Pause size={11}/> Pause</button>
                      <button type="button" onClick={() => void act("stopSandbox", sandbox)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-50"><Square size={11}/> Stop</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => void act(paused ? "resumeSandbox" : "startSandbox", sandbox)} disabled={Boolean(busy) || starting} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-50"><Play size={11}/> {paused ? "Resume" : stopped ? "Start" : "Start"}</button>
                  )}
                  <button type="button" onClick={() => void act("deleteSandbox", sandbox)} disabled={Boolean(busy) || canDeleteSandbox === false} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-[10px] font-semibold text-rose-700 disabled:opacity-50"><Trash2 size={11}/> Delete</button>
                </div>
              </div>
            </article>;
          })}
        </div> : <div className="mt-3 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center">
          <HardDrive size={18} className="mx-auto text-slate-400"/>
          <p className="mt-2 text-xs font-semibold text-slate-800">No Daytona Linux VMs found</p>
          <p className="mt-1 text-[10px] leading-5 text-slate-500">Create a VM above. Daytona creates and bills compute within your organization.</p>
        </div>}
      </div>

    </section>
    </>
  );
}
