"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Activity, ArrowRight, Boxes, CheckCircle2, Cloud, Database, FileText,
  Search, ShieldCheck, Sparkles, TerminalSquare
} from "lucide-react";
import HomeAvailability from "./home-availability";
import EvechainLoader from "./evechain-loader";
import ProviderLogo from "./provider-logo";

type Provider = {
  id: string;
  name: string;
  accountInspection?: boolean;
  serverProvisioning?: boolean;
  connected?: boolean;
  catalogMode?: "plans" | "inventory" | "notebooks";
  connection?: { accountLabel?: string | null; connectedAt?: number; verifiedAt?: number } | null;
};
type Capabilities = {
  databaseReady?: boolean;
  betaBootstrapReady?: boolean;
  provisioningEnabled?: boolean;
  reason?: string;
  code?: string;
};

export default function DashboardPanel() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [providerResponse, statusResponse] = await Promise.all([
          fetch("/api/providers", { cache: "no-store" }),
          fetch("/api/deployment/capabilities", { cache: "no-store" })
        ]);
        const [providerData, statusData] = await Promise.all([providerResponse.json(), statusResponse.json()]);
        if (!active) return;
        if (!providerResponse.ok) throw new Error(providerData.error || "Provider catalogue is unavailable.");
        if (!statusResponse.ok) throw new Error(statusData.reason || statusData.error || "Readiness could not be checked.");
        setProviders(Array.isArray(providerData.providers) ? providerData.providers : []);
        setCapabilities(statusData);
        setError("");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Workspace data could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  const metrics = [
    { label: "Connected providers", value: loading ? "Checking" : String(providers.filter(provider => provider.connected).length), detail: "Accounts linked to your workspace", icon: Cloud },
    { label: "Deployment database", value: loading ? "Checking" : capabilities?.databaseReady ? "Connected" : "Not ready", detail: "Workspace deployment data service", icon: Database },
    { label: "VM provisioning", value: loading ? "Checking" : capabilities?.provisioningEnabled ? "Enabled" : "Safely gated", detail: "No machine is created by account inspection", icon: ShieldCheck }
  ];

  return (
    <>
    {loading ? <EvechainLoader fullScreen label="Loading your Evechain workspace…" /> : null}
    <main id="main-content" className="mx-auto w-full max-w-[1500px] px-4 pb-16 pt-8 sm:px-7 lg:px-10 lg:pt-11">
      <header className="mb-8 flex flex-col justify-between gap-5 border-b border-slate-200 pb-7 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Evechain workspace</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-.045em] text-slate-950 sm:text-4xl">Dashboard</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Your infrastructure, deployment readiness and node operations in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/search" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"><Sparkles size={15}/> EVE Intelligence</Link>
          <Link href="/deploy" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800">Connect provider <ArrowRight size={15}/></Link>
        </div>
      </header>

      <section className="grid gap-0 border-y border-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-slate-200" aria-label="Workspace summary">
        {metrics.map(({ label, value, detail, icon: Icon }) => <div key={label} className="flex items-start gap-4 py-5 sm:px-5 first:sm:pl-0 last:sm:pr-0">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><Icon size={18}/></span>
          <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold tracking-tight text-slate-950">{value}</p><p className="mt-1 text-[11px] leading-5 text-slate-500">{detail}</p></div>
        </div>)}
      </section>

      <section className="mt-8 border-y border-slate-200 py-6" aria-labelledby="connected-infrastructure-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Your infrastructure</p>
            <h2 id="connected-infrastructure-title" className="mt-1 font-display text-xl font-semibold tracking-tight text-slate-950">Connected providers</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">Provider accounts stay attached to your Evechain workspace. Open a connection or go directly to its deployment pipeline.</p>
          </div>
          <Link href="/deployments" className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Open Deployments <ArrowRight size={14}/></Link>
        </div>
        {providers.some(provider => provider.connected) ? (
          <div className="mt-4 divide-y divide-slate-200 border-t border-slate-100">
            {providers.filter(provider => provider.connected).map(provider => <article key={provider.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <ProviderLogo id={provider.id} name={provider.name} size={26}/>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                    {provider.name}
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700"><CheckCircle2 size={12}/> Connected</span>
                    {provider.catalogMode === "notebooks" ? <span className="text-[10px] font-medium text-slate-500">Temporary compute</span> : null}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">{provider.connection?.accountLabel || "Provider account verified"}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Link href={"/deploy?provider=" + encodeURIComponent(provider.id) + "#provider-connection"} className="text-xs font-semibold text-slate-600 hover:text-slate-950">Manage account</Link>
                <Link href={"/deployments?provider=" + encodeURIComponent(provider.id)} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-slate-950 px-3 text-xs font-semibold text-white hover:bg-slate-800">
                  {provider.catalogMode === "notebooks" ? "View compute" : "Run a node"} <ArrowRight size={13}/>
                </Link>
              </div>
            </article>)}
          </div>
        ) : (
          <div className="mt-4 flex flex-col items-start gap-3 border-t border-dashed border-slate-200 py-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-slate-500">No provider accounts connected yet. Once verified, they will appear here automatically.</p>
            <Link href="/providers" className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700">Connect a provider <ArrowRight size={14}/></Link>
          </div>
        )}
      </section>

      <div className="mt-8 grid items-start gap-9 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,.65fr)]">
        <section className="min-w-0 border-y border-slate-200 py-6">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Infrastructure</p>
          <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-slate-950">Choose where your node can run.</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">Browse the single connected-provider directory, compare verified free tiers and trial offers, and connect a cloud account you control.</p>
          <Link href="/providers" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800">
            Browse VPS providers <ArrowRight size={15}/>
          </Link>
        </section>

        <aside className="min-w-0 space-y-7">
          <section>
            <div className="mb-4"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Live operations</p><h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-slate-950">Readiness at a glance</h2></div>
            <HomeAvailability/>
            <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
              {[
                { label: "Network bootstrap", value: loading ? "Checking" : capabilities?.betaBootstrapReady ? "Configured" : "Awaiting launch", ok: Boolean(capabilities?.betaBootstrapReady), icon: Activity },
                { label: "VM provisioning", value: loading ? "Checking" : capabilities?.provisioningEnabled ? "Enabled" : "Held safely", ok: Boolean(capabilities?.provisioningEnabled), icon: ShieldCheck }
              ].map(({ label, value, ok, icon: Icon }) => <div key={label} className="flex items-center gap-3 py-3">
                <Icon size={16} className="text-slate-400"/>
                <span className="flex-1 text-xs font-medium text-slate-600">{label}</span>
                <span className={"text-[10px] font-semibold " + (ok ? "text-emerald-700" : "text-amber-700")}>{value}</span>
              </div>)}
            </div>
            {error ? <p role="alert" className="mt-3 text-xs leading-5 text-rose-700">{error}</p> : null}
            {capabilities?.reason ? <p className="mt-3 text-xs leading-6 text-slate-500">{capabilities.reason}</p> : null}
            <Link href="/status" className="mt-3 inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700 hover:text-blue-900">Open full network status <ArrowRight size={14}/></Link>
          </section>

          <section className="border-t border-slate-200 pt-6">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Quick access</p>
            <div className="mt-3 divide-y divide-slate-200 border-y border-slate-200">
              {[
                { href: "/deployments", label: "Deployment centre", description: "Review launch gates", icon: Boxes },
                { href: "/console", label: "Operator console", description: "Manage an existing node", icon: TerminalSquare },
                { href: "/guide", label: "Guides & documentation", description: "Learn the workflow", icon: FileText },
                { href: "/search", label: "EVE Intelligence", description: "Search using natural language", icon: Search }
              ].map(({ href, label, description, icon: Icon }) => <Link href={href} key={href} className="flex min-h-[58px] items-center gap-3 py-3 transition hover:bg-slate-50">
                <Icon size={16} className="text-slate-400"/>
                <span className="min-w-0 flex-1"><strong className="block text-xs font-semibold text-slate-800">{label}</strong><small className="mt-1 block text-[10px] text-slate-500">{description}</small></span>
                <ArrowRight size={14} className="text-slate-300"/>
              </Link>)}
            </div>
          </section>
        </aside>
      </div>
    </main>
    </>
  );
}
