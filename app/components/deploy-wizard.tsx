"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, ExternalLink, Info, LockKeyhole, ShieldCheck } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import EvechainLoader from "./evechain-loader";
import { recommendVpsPlan } from "../../lib/vps-recommendations.mjs";

type Provider = {
  id: string;
  name: string;
  accountInspection?: boolean;
  serverProvisioning?: boolean;
  credentialFormat?: "token" | "json";
  credentialHint?: string;
  documentationUrl?: string | null;
  catalogMode?: "plans" | "inventory";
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
  if (!items?.length) return <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">No {kind} were returned by this provider.</p>;
  const recommendation = kind === "plans" ? recommendVpsPlan(items) : null;
  const displayItems = recommendation
    ? [...items].sort((left, right) => Number(right.id === recommendation.id) - Number(left.id === recommendation.id))
    : items;
  return <>
    {recommendation ? <p className="mt-2 text-[11px] leading-5 text-slate-500">Recommended from the provider's returned plans using listed CPU, memory, storage and monthly price.</p> : null}
    <div className="mt-3 divide-y divide-slate-100 overflow-hidden border-y border-slate-200">
      {displayItems.map(item => <div key={item.id} className="flex flex-col gap-2 bg-white px-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <strong className="text-sm font-semibold text-slate-900">{item.name}</strong>
          {recommendation?.id === item.id ? <span title={recommendation.reason} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold text-emerald-700">Recommended</span> : null}
        </span>
        <span className="break-words text-xs text-slate-500 sm:text-right">{kind === "regions" ? item.id : formatPlan(item)}</span>
      </div>)}
    </div>
  </>;
}

export default function DeployWizard() {
  const [selected, setSelected] = useState<Provider | null>(null);
  const [credentials, setCredentials] = useState("");
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [canProvision, setCanProvision] = useState(false);

  useEffect(() => {
    let active = true;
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
        const requestedId = new URLSearchParams(window.location.search).get("provider");
        const requestedProvider = available.find(provider =>
          provider.id === requestedId && provider.accountInspection === true
        );
        setSelected(requestedProvider || null);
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
    setCredentials("");
    setResult(null);
    setError("");
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !credentials.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/providers/" + encodeURIComponent(selected.id) + "/inspect", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ credentials: credentials.trim() }),
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Provider account verification failed.");
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Provider verification failed.");
    } finally {
      setCredentials("");
      setLoading(false);
    }
  }

  return (
    <>
      {catalogLoading ? <EvechainLoader fullScreen label="Loading provider connection…"/> : loading ? <EvechainLoader fullScreen label={"Connecting " + (selected?.name || "provider") + " securely…"}/> : null}
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section id="provider-connection" className="min-w-0 scroll-mt-24">
          {!selected ? <div className="border-y border-slate-200 px-4 py-9 sm:px-6">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Provider connection</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-950">Choose from the connected-provider directory.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Select a provider from the directory to open its connection form here. This page does not repeat the VPS showcase.</p>
            <Link href="/providers" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800">
              Browse supported providers <ArrowRight size={14}/>
            </Link>
            {error ? <p className="mt-4 text-sm text-rose-700" role="alert">{error}</p> : null}
          </div> : <>
            <div className="border-b border-slate-100 px-4 py-6 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Provider account</p>
                  <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-950">Connect {selected.name} to Evechain</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Verify account access and retrieve the resources this provider exposes to your credentials.</p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={resetConnection}>Choose another</Button>
              </div>
            </div>

            <div className="px-4 py-6 sm:px-6">
              <div className="mb-5 flex items-start gap-3 rounded-xl bg-blue-50/70 p-4">
                <LockKeyhole size={17} className="mt-0.5 shrink-0 text-blue-700"/>
                <div className="min-w-0">
                  <p className="text-xs leading-6 text-slate-700">{selected.credentialFormat === "json" ? "This provider uses a credential bundle. Paste the requested JSON fields exactly as described below." : "Use an API token from your provider. Never enter your account password."} Evechain uses these credentials only for this verification request and does not save them.</p>
                  {selected.documentationUrl ? <a href={selected.documentationUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900">Provider API documentation <ExternalLink size={12}/></a> : null}
                </div>
              </div>

              <form className="grid gap-4" onSubmit={verify}>
                <div className="grid gap-2">
                  <label htmlFor="provider-credentials" className="text-xs font-semibold text-slate-700">{selected.credentialFormat === "json" ? "JSON credentials" : "API token"}</label>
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
                    minLength={12}
                    maxLength={16384}
                    required
                    value={credentials}
                    onChange={event => setCredentials(event.target.value)}
                    className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-950 outline-none placeholder:text-slate-400 hover:outline-none focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    placeholder="Paste your provider API token"
                  />}
                  <p className="text-xs leading-5 text-slate-500">{selected.credentialHint || "Use a scoped credential with the minimum permissions needed for account and resource inspection."}</p>
                  <p className="text-[11px] leading-5 text-slate-500">Credentials are cleared when the request completes. Re-enter them for a later check; Evechain has not saved a persistent provider credential.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button type="submit" disabled={loading || !credentials.trim()}>{loading ? "Verifying…" : "Verify connection"}</Button>
                  <Button type="button" variant="secondary" onClick={resetConnection}>Cancel</Button>
                </div>
                {error ? <p className="text-sm text-rose-700" role="alert">{error}</p> : null}
              </form>
            </div>
          </>}

          {result ? <section className="border-t border-slate-100 px-4 py-6 sm:px-6" aria-live="polite">
            <div className="flex flex-wrap items-center gap-3">
              <CheckCircle2 size={20} className="text-emerald-600"/>
              <h3 className="text-lg font-semibold text-slate-950">{result.name} connection verified</h3>
              <Badge tone="success">Verified</Badge>
            </div>
            <p className="mt-2 text-sm text-slate-500">{result.account?.email || result.account?.account || result.account?.project || "Provider account authorized"}. Credentials cleared; nothing has been stored.</p>
            {result.catalogMode === "inventory" ? <p className="mt-3 text-xs leading-5 text-slate-600">This provider adapter returns existing VPS inventory for your account rather than public plans to purchase.</p> : null}
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div><h4 className="text-sm font-semibold text-slate-900">Available regions</h4><DataRows items={result.regions || []} kind="regions"/></div>
              <div><h4 className="text-sm font-semibold text-slate-900">{result.catalogMode === "inventory" ? "Existing VPS inventory" : "Available VPS plans"}</h4><DataRows items={result.plans || []} kind="plans"/></div>
            </div>
          </section> : null}
        </section>

        <aside className="min-w-0 space-y-6">
          <section className="border-t border-slate-200 pt-5">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">Billing and ownership</p>
            <h3 className="mt-2 text-lg font-semibold tracking-tight text-slate-950">Your cloud account stays yours.</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">Your provider bills for compute, storage, public IP addresses, bandwidth, backups and applicable taxes. Evechain does not resell your server.</p>
            <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700"/> Credentials are not stored by Evechain.</div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2"><Info size={17} className="text-blue-700"/><h3 className="text-sm font-semibold text-slate-950">Before you continue</h3></div>
            <p className="mt-3 text-xs leading-6 text-slate-600">Create a credential with read-only account, region and server-catalogue permissions. Do not share your main account password or keys with anyone.</p>
            <Link href="/guide" className="mt-4 inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700 hover:text-blue-900">Read the setup guide <ExternalLink size={13}/></Link>
          </section>

          {!canProvision ? <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4" role="status">
            <AlertCircle size={17} className="mt-0.5 shrink-0 text-amber-700"/>
            <p className="text-xs leading-6 text-amber-900">Account connection is available, but Evechain VM creation and automatic node bootstrap are not enabled yet. No server or provider charge is created by this check.</p>
          </div> : null}
        </aside>
      </div>
    </>
  );
}
