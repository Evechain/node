"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle, ArrowRight, Boxes, CheckCircle2, Cloud, Database,
  LockKeyhole, Server, ShieldCheck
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

export default function DeploymentCenter() {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/deployment/capabilities", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.reason || data.error || "Deployment readiness is unavailable.");
        if (!active) return;
        setReadiness(data);
        setError("");
        setUpdatedAt(new Date().toLocaleTimeString());
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Deployment readiness is unavailable.");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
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
    return () => { active = false; source.close(); };
  }, []);

  const stages = [
    { label: "Provider account inspection", description: "Check a supported cloud account and retrieve live regions and machine catalogue details.", value: "Available", state: "ready", icon: Cloud },
    { label: "Deployment database", description: "The account and deployment service database must be available.", value: readiness ? (readiness.databaseReady ? "Connected" : "Not ready") : "Checking", state: readiness?.databaseReady ? "ready" : "pending", icon: Database },
    { label: "Shared Beta network bootstrap", description: "Canonical network identity and bootstrap data must be published and verified.", value: readiness ? (readiness.betaBootstrapReady ? "Configured" : "Awaiting launch package") : "Checking", state: readiness?.betaBootstrapReady ? "ready" : "pending", icon: ShieldCheck },
    { label: "VM creation and configuration", description: "The provider lifecycle must be independently enabled before a billable machine can be requested.", value: readiness ? (readiness.provisioningEnabled ? "Enabled" : "Safely gated") : "Checking", state: readiness?.provisioningEnabled ? "ready" : "blocked", icon: Server }
  ];

  return (
    <>
    {loading ? <EvechainLoader fullScreen label="Checking deployment readiness…"/> : null}
    <main id="main-content" className="mx-auto w-full max-w-[1500px] px-4 pb-16 pt-8 sm:px-7 lg:px-10 lg:pt-11">
      <header className="mb-8 flex flex-col justify-between gap-5 border-b border-slate-200 pb-7 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Infrastructure lifecycle</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-.045em] text-slate-950 sm:text-4xl">Deployments</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Review every prerequisite before a node can be deployed into your cloud account. No server is created by checking readiness.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3"><LiveIndicator/><Link href="/deploy" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800">Inspect a provider <ArrowRight size={14}/></Link></div>
      </header>

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-base font-semibold text-slate-950">Deployment pipeline</h2><p className="mt-1 text-xs text-slate-500">Current state from the deployment controller</p></div>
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
              <div><h2 className="text-base font-semibold text-slate-950">Deployment records</h2><p className="mt-1 text-xs text-slate-500">Only accepted VM lifecycle jobs will appear here.</p></div>
              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-semibold text-slate-500">History unavailable</span>
            </div>
            <div className="mt-4 flex flex-col items-start gap-3 border-y border-dashed border-slate-200 py-8 sm:flex-row sm:items-center">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><Boxes size={18}/></span>
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-800">No deployment records are available yet</p><p className="mt-1 max-w-2xl text-xs leading-6 text-slate-500">This version exposes readiness checks but does not yet provide a VM job history endpoint. The deployment request API currently rejects VM creation while the launch requirements are gated.</p></div>
              <Link href="/guide" className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Read the deployment guide <ArrowRight size={14}/></Link>
            </div>
          </section>
        </section>

        <aside className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2"><LockKeyhole size={17} className="text-slate-500"/><h2 className="text-sm font-semibold text-slate-950">Provisioning protection</h2></div>
            <p className="mt-3 text-xs leading-6 text-slate-600">Account checks and catalogue reads do not create cloud machines. Provider billing only begins when a real server is explicitly created in your provider account.</p>
            <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-amber-800"><AlertTriangle size={15} className="mt-0.5 shrink-0"/> VM creation remains fail-closed until the shared Beta launch and provider lifecycle are verified.</div>
          </section>
          <section className="border-t border-slate-200 pt-5">
            <p className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">Next action</p>
            <h2 className="mt-2 text-lg font-semibold tracking-tight text-slate-950">Prepare your cloud account.</h2>
            <p className="mt-2 text-xs leading-6 text-slate-600">You can check access and review current regions or server plans before deployment is enabled.</p>
            <Link href="/deploy" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800">Explore providers <ArrowRight size={14}/></Link>
          </section>
        </aside>
      </div>
    </main>
    </>
  );
}
