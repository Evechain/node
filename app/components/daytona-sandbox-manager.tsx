"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle, CheckCircle2, ExternalLink, HardDrive, LoaderCircle,
  Pause, Play, Plus, RefreshCw, Server, Trash2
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

const SANDBOX_SIZES = [
  { id: "small", label: "Small Linux VM", specs: "1 vCPU · 1 GiB RAM · 5 GiB disk" },
  { id: "medium", label: "Medium Linux VM", specs: "2 vCPU · 4 GiB RAM · 10 GiB disk" },
  { id: "large", label: "Large Linux VM", specs: "4 vCPU · 8 GiB RAM · 20 GiB disk" }
];

type DaytonaImage = { id: string; name?: string | null; default: boolean; status: string };

function statusLabel(status: string) {
  return status.replaceAll("_", " ").replace(/^./, value => value.toUpperCase());
}

function sandboxState(status: string) {
  return String(status || "").toLowerCase();
}

export default function DaytonaSandboxManager({ initialSandboxes = [], defaultImage = null }: { initialSandboxes?: DaytonaSandbox[]; defaultImage?: DaytonaImage | null }) {
  const [sandboxes, setSandboxes] = useState<DaytonaSandbox[]>(initialSandboxes);
  const [defaultImageState, setDefaultImageState] = useState<DaytonaImage | null>(defaultImage);
  const [size, setSize] = useState("medium");
  const [acknowledgeUsage, setAcknowledgeUsage] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setSandboxes(initialSandboxes);
    setDefaultImageState(defaultImage);
  }, [initialSandboxes, defaultImage]);

  async function refresh() {
    setBusy("refresh");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/daytona/sandboxes", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Daytona sandbox list could not be refreshed.");
      setSandboxes(Array.isArray(data.sandboxes) ? data.sandboxes : []);
      setDefaultImageState(data.defaultImage || null);
      setNotice("Daytona sandbox inventory refreshed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daytona sandbox inventory could not be refreshed.");
    } finally {
      setBusy("");
    }
  }

  async function act(action: "createSandbox" | "sandboxStatus" | "startSandbox" | "resumeSandbox" | "stopSandbox" | "deleteSandbox", sandbox?: DaytonaSandbox) {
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
          size,
          name: "evechain-" + Date.now(),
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
        setNotice("Daytona accepted the sandbox. Check its state below; creation does not deploy Evechain Core by itself.");
      } else if (action === "deleteSandbox" && result?.deleted) {
        setSandboxes(current => current.filter(item => item.id !== result.id));
        setNotice("Daytona sandbox deleted.");
      } else if (result?.id) {
        setSandboxes(current => [result, ...current.filter(item => item.id !== result.id)]);
        setNotice(action === "startSandbox" ? "Daytona sandbox start requested." : action === "stopSandbox" ? "Daytona sandbox stopped." : "Sandbox status refreshed.");
      } else {
        await refresh();
        setNotice("Daytona operation completed.");
      }
      window.dispatchEvent(new Event("evechain-provider-connections-changed"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daytona sandbox operation failed.");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="daytona-sandboxes-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.15em] text-blue-700">Daytona compute</p>
          <h4 id="daytona-sandboxes-title" className="mt-1 text-base font-semibold text-slate-950">Persistent Linux sandboxes</h4>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">Create a Linux VM sandbox for repositories, shell commands, dependency installation, Core builds and testing. Its filesystem survives stop/start.</p>
        </div>
        <a href="https://app.daytona.com" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-blue-700">Daytona dashboard <ExternalLink size={12}/></a>
      </div>

      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
        <p className="flex items-center gap-2 text-xs font-semibold text-amber-950"><AlertTriangle size={14}/> Credit and runtime limits</p>
        <p className="mt-1 text-[11px] leading-5 text-amber-900">Starter advertises a one-time $200 compute credit with no payment card required to start. It is not a monthly allowance. Evechain configures each persistent sandbox to pause after one hour, so you can resume it with its disk and paused process state retained. Starter sessions are limited to one hour; usage after available credits may be billed per second. Daytona says stopped sandboxes do not consume compute and disk is free; attached volumes may be billed separately. Stop or delete compute you are not using.</p>
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
        {defaultImageState?.id ? (
          <p className="text-[11px] leading-5 text-slate-700">Ready platform Linux image: <strong>{defaultImageState.name || defaultImageState.id}</strong>. New sandboxes use this image with persistent storage enabled.</p>
        ) : (
          <p className="text-[11px] leading-5 text-amber-800">No ready platform Linux image is available to this Daytona project. Configure or enable a default Linux image in Daytona before creating a sandbox; Evechain will not create one with an unverified image.</p>
        )}
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="grid gap-1.5">
          <span className="text-xs font-semibold text-slate-800">Linux VM size</span>
          <select value={size} onChange={event => setSize(event.target.value)} disabled={Boolean(busy)} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800">
            {SANDBOX_SIZES.map(item => <option key={item.id} value={item.id}>{item.label} — {item.specs}</option>)}
          </select>
        </label>
        <button type="button" disabled={Boolean(busy) || !acknowledgeUsage || !defaultImageState?.id} onClick={() => void act("createSandbox")} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
          {busy === "create" ? <LoaderCircle size={14} className="animate-spin"/> : <Plus size={14}/>}
          {busy === "create" ? "Creating sandbox…" : "Create persistent sandbox"}
        </button>
      </div>
      <label className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-slate-600">
        <input type="checkbox" checked={acknowledgeUsage} onChange={event => setAcknowledgeUsage(event.target.checked)} disabled={Boolean(busy)} className="mt-1 size-4 rounded border-slate-300"/>
        I understand Daytona's credit is one-time, sessions have a one-hour Starter limit, and additional usage can incur charges in my Daytona account.
      </label>

      <div className="mt-6 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div><h5 className="text-sm font-semibold text-slate-900">Your Daytona sandboxes</h5><p className="mt-1 text-[10px] text-slate-500">Managed directly in your connected Daytona project</p></div>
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
                      {sandbox.memory ? <span>· {sandbox.memory} RAM</span> : null}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <button type="button" onClick={() => void act("sandboxStatus", sandbox)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-50">Check</button>
                  {running ? <button type="button" onClick={() => void act("stopSandbox", sandbox)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-50"><Pause size={11}/> Stop</button> : <button type="button" onClick={() => void act(paused ? "resumeSandbox" : "startSandbox", sandbox)} disabled={Boolean(busy) || starting} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-semibold text-slate-700 disabled:opacity-50"><Play size={11}/> {paused ? "Resume" : "Start"}</button>}
                  <button type="button" onClick={() => void act("deleteSandbox", sandbox)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-[10px] font-semibold text-rose-700 disabled:opacity-50"><Trash2 size={11}/> Delete</button>
                </div>
              </div>
            </article>;
          })}
        </div> : <div className="mt-3 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center">
          <HardDrive size={18} className="mx-auto text-slate-400"/>
          <p className="mt-2 text-xs font-semibold text-slate-800">No Daytona sandboxes found</p>
          <p className="mt-1 text-[10px] leading-5 text-slate-500">Create a sandbox above. Daytona creates the compute in your own project and bills that project.</p>
        </div>}
      </div>

      {error ? <p className="mt-4 text-xs leading-5 text-rose-700" role="alert">{error}</p> : null}
      {notice ? <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-emerald-800" role="status"><CheckCircle2 size={14} className="mt-0.5 shrink-0"/>{notice}</p> : null}
    </section>
  );
}
