"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, ExternalLink, Info, LockKeyhole, Search, ShieldCheck, X } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import ProviderLogo from "./provider-logo";
import EvechainLoader from "./evechain-loader";
import { recommendVpsPlan } from "../../lib/vps-recommendations.mjs";

type Provider = {
  id: string;
  name: string;
  accountInspection?: boolean;
  serverProvisioning?: boolean;
};

function formatMemory(plan: any) {
  if (plan.memoryMb) return Math.round(plan.memoryMb / 1024) + " GB RAM";
  if (plan.memoryGb) return plan.memoryGb + " GB RAM";
  return "RAM not listed";
}

function formatPlan(plan: any) {
  return [
    (plan.vcpus ?? "—") + " vCPU",
    formatMemory(plan),
    plan.diskGb ? plan.diskGb + " GB disk" : null,
    plan.priceMonthly ? plan.priceMonthly + "/month" : null
  ].filter(Boolean).join(" · ");
}

function DataRows({ items, kind }: { items: any[]; kind: "regions" | "plans" }) {
  if (!items?.length) return <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">No {kind} were returned by this provider.</p>;
  const recommendation = kind === "plans" ? recommendVpsPlan(items) : null;
  const displayItems = recommendation
    ? [...items].sort((left, right) => Number(right.id === recommendation.id) - Number(left.id === recommendation.id))
    : items;
  return <>
    {recommendation ? <p className="mt-2 text-[11px] leading-5 text-slate-500">Recommended plan is selected from this provider’s live catalogue using listed CPU, memory, storage and monthly price.</p> : null}
    <div className="mt-3 divide-y divide-slate-100 overflow-hidden border-y border-slate-200">
      {displayItems.map(item => <div key={item.id} className="flex flex-col gap-2 bg-white px-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <strong className="text-sm font-semibold text-slate-900">{item.name}</strong>
          {recommendation?.id === item.id ? <span title={recommendation.reason} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold text-emerald-700"><span className="size-1.5 rounded-full bg-emerald-500"/>Recommended</span> : null}
        </span>
        <span className="break-words text-xs text-slate-500 sm:text-right">{kind === "regions" ? item.id : formatPlan(item)}</span>
      </div>)}
    </div>
  </>;
}

function normalize(value: string) {
  return value.toLocaleLowerCase().normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const providerKeywords: Record<string, string> = {
  digitalocean: "droplets simple cloud hosting developer friendly",
  hetzner: "europe germany affordable cloud servers amd intel",
  vultr: "global cloud compute high frequency vps",
  linode: "akamai linode shared dedicated cpu global cloud",
  upcloud: "maxiops fast storage cloud server",
  scaleway: "europe france poland netherlands cloud instances"
};

export default function DeployWizard() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [selected, setSelected] = useState<Provider | null>(null);
  const [providerSearch, setProviderSearch] = useState("");
  const [token, setToken] = useState("");
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [canProvision, setCanProvision] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [capsResponse, providerResponse] = await Promise.all([
          fetch("/api/deployment/capabilities", { cache: "no-store" }),
          fetch("/api/providers", { cache: "no-store" })
        ]);
        const [caps, providerData] = await Promise.all([capsResponse.json(), providerResponse.json()]);
        if (!providerResponse.ok) throw new Error(providerData.error || "The provider catalogue could not be loaded.");
        if (!active) return;
        setCanProvision(Boolean(caps?.provisioningEnabled));
        const available = Array.isArray(providerData.providers) ? providerData.providers : [];
        setProviders(available);

        // Directory links can open this page with a supported provider preselected.
        const requestedId = new URLSearchParams(window.location.search).get("provider");
        const requestedProvider = available.find((provider: Provider) =>
          provider.id === requestedId && provider.accountInspection === true
        );
        if (requestedProvider) setSelected(requestedProvider);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "The provider catalogue could not be loaded.");
      } finally {
        if (active) setCatalogLoading(false);
      }
    };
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

  const filteredProviders = useMemo(() => {
    const query = normalize(providerSearch);
    if (!query) return providers;
    const terms = query.split(/\\s+/).filter(Boolean);
    return providers.filter(provider => {
      const text = normalize(provider.name + " " + provider.id + " " + (providerKeywords[provider.id] || ""));
      return terms.every(term => text.includes(term) || text.split(" ").some(word => word.startsWith(term)));
    });
  }, [providerSearch, providers]);

  const connect = (provider: Provider) => {
    setSelected(provider);
    setToken("");
    setResult(null);
    setError("");
  };

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !token.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/providers/" + encodeURIComponent(selected.id) + "/inspect", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ token: token.trim() }),
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Provider account verification failed.");
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Provider verification failed.");
    } finally {
      setToken("");
      setLoading(false);
    }
  }

  const resetSelection = () => {
    setSelected(null);
    setToken("");
    setResult(null);
    setError("");
  };

  return (
    <>
      {catalogLoading ? <EvechainLoader fullScreen label="Loading VPS providers…"/> : loading ? <EvechainLoader fullScreen label="Checking your cloud account…"/> : null}
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
      <section id="provider-connection" className="min-w-0 scroll-mt-24">
        <div className="border-b border-slate-100 px-4 py-6 sm:px-6">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">Infrastructure</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-950">Select your cloud provider</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Choose a supported provider, then verify your API token to inspect its live VPS options.</p>
          </div>

          <div className="relative mt-5 max-w-2xl">
            <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/>
            <label htmlFor="provider-catalog-search" className="sr-only">Search VPS providers</label>
            <input
              id="provider-catalog-search"
              type="search"
              value={providerSearch}
              onChange={event => setProviderSearch(event.target.value)}
              placeholder="Search VPS providers…"
              autoComplete="off"
              className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:outline-none focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {providerSearch ? <button type="button" onClick={() => setProviderSearch("")} aria-label="Clear provider search" className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-200 hover:outline-none"><X size={15}/></button> : null}
          </div>
        </div>

        <div className="px-4 py-5 sm:px-6">
          {!catalogLoading && filteredProviders.length > 0 ? <div className="divide-y divide-slate-200 border-y border-slate-200">
            {filteredProviders.map(provider => {
              const active = selected?.id === provider.id;
              return <button
                type="button"
                key={provider.id}
                aria-pressed={active}
                onClick={() => connect(provider)}
                disabled={!provider.accountInspection}
                className={"group flex min-h-[76px] w-full items-center gap-4 border-0 px-2 py-4 text-left transition hover:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 " + (active ? "bg-blue-50/70" : "bg-transparent hover:bg-slate-50")}
              >
                <ProviderLogo id={provider.id} name={provider.name} size={26}/>
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm font-semibold text-slate-900">{provider.name}</strong>
                  <small className="mt-1 block text-xs text-slate-500">{provider.accountInspection ? "Connect account" : "Unavailable"}</small>
                </span>
                {active ? <CheckCircle2 size={18} className="text-blue-700"/> : <ArrowRight size={16} className="text-slate-400 transition group-hover:translate-x-0.5"/>}
              </button>;
            })}
          </div> : null}

          {catalogLoading ? <div className="py-8 text-sm text-slate-500">Loading providers…</div> : null}
          {!catalogLoading && filteredProviders.length === 0 ? <div className="border-y border-slate-200 px-4 py-10 text-center">
            <Search size={21} className="mx-auto text-slate-300"/>
            <p className="mt-3 text-sm font-semibold text-slate-800">No providers match that search</p>
            <p className="mt-1 text-xs text-slate-500">Try a provider name or terms such as “Europe”, “global” or “cloud”.</p>
            <button type="button" onClick={() => setProviderSearch("")} className="mt-4 text-xs font-semibold text-blue-700 hover:text-blue-900">Show all providers</button>
          </div> : null}

          {selected ? <section className="mt-8 border-t border-slate-100 pt-6" aria-labelledby="provider-connect-title">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">Provider account</p>
                <h3 id="provider-connect-title" className="mt-1 text-lg font-semibold text-slate-950">Connect {selected.name} to Evechain</h3>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={resetSelection}>Choose another</Button>
            </div>

            <div className="mb-5 flex items-start gap-3 rounded-xl bg-blue-50/70 p-4">
              <LockKeyhole size={17} className="mt-0.5 shrink-0 text-blue-700"/>
              <p className="text-xs leading-6 text-slate-600">Use an API token from your provider. Never enter your account password. Evechain uses the token to verify access and read available regions and plans. The token is not saved.</p>
            </div>

            <form className="grid gap-4" onSubmit={verify}>
              <div className="grid gap-2">
                <label htmlFor="provider-token" className="text-xs font-semibold text-slate-700">API token</label>
                <input
                  id="provider-token"
                  type="password"
                  autoComplete="off"
                  minLength={12}
                  maxLength={4096}
                  required
                  value={token}
                  onChange={event => setToken(event.target.value)}
                  className="min-h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-950 outline-none placeholder:text-slate-400 hover:outline-none focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  placeholder="Paste your provider API token"
                />
                <p className="text-xs leading-5 text-slate-500">The token is sent for verification and cleared when the request completes.</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="submit" disabled={loading || !token.trim()}>{loading ? "Checking account…" : "Verify connection"}</Button>
                <Button type="button" variant="secondary" onClick={resetSelection}>Cancel</Button>
              </div>
              {error ? <p className="text-sm text-rose-700" role="alert">{error}</p> : null}
            </form>
          </section> : null}

          {result ? <section className="mt-8 border-t border-slate-100 pt-6" aria-live="polite">
            <div className="flex flex-wrap items-center gap-3">
              <CheckCircle2 size={20} className="text-emerald-600"/>
              <h3 className="text-lg font-semibold text-slate-950">{result.name} connection verified</h3>
              <Badge tone="success">Verified</Badge>
            </div>
            <p className="mt-2 text-sm text-slate-500">{result.account?.email || result.account?.account || "Provider account authorized"} · Token cleared. Re-enter it next time; Evechain has not saved a persistent provider credential.</p>
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div><h4 className="text-sm font-semibold text-slate-900">Available regions</h4><DataRows items={result.regions || []} kind="regions"/></div>
              <div><h4 className="text-sm font-semibold text-slate-900">VPS options</h4><DataRows items={result.plans || []} kind="plans"/></div>
            </div>
          </section> : null}
        </div>
      </section>

      <aside className="min-w-0 space-y-6">
        <section className="border-t border-slate-200 pt-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Billing and ownership</p>
          <h3 className="mt-2 text-lg font-semibold tracking-tight text-slate-950">Your cloud account stays yours.</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">Your provider bills for compute, storage, public IP addresses, bandwidth, backups and applicable taxes. Evechain does not resell your server.</p>
          <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700"/> Your provider token is not stored by Evechain.</div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2"><Info size={17} className="text-blue-700"/><h3 className="text-sm font-semibold text-slate-950">Before you continue</h3></div>
          <p className="mt-3 text-xs leading-6 text-slate-600">Have an account with your chosen provider and create an API token in its dashboard. Use the minimum permissions needed to read account, region and server-plan information.</p>
          <Link href="/guide" className="mt-4 inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-blue-700 hover:text-blue-900">Read the setup guide <ExternalLink size={13}/></Link>
        </section>

        {!canProvision ? <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4" role="status">
          <AlertCircle size={17} className="mt-0.5 shrink-0 text-amber-700"/>
          <p className="text-xs leading-6 text-amber-900">Node deployment is not available yet. You can connect and inspect a provider account, but Evechain will not create a server or start a billable deployment.</p>
        </div> : null}
      </aside>
      </div>
    </>
  );
}
