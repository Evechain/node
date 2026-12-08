"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, Cloud, ExternalLink, Info, LockKeyhole, Server, ShieldCheck } from "lucide-react";
import LiveIndicator from "./live-indicator";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

function formatMemory(plan) {
  if (plan.memoryMb) return Math.round(plan.memoryMb / 1024) + " GB RAM";
  if (plan.memoryGb) return plan.memoryGb + " GB RAM";
  return "RAM not listed";
}

function formatPlan(plan) {
  return [(plan.vcpus ?? "—") + " vCPU", formatMemory(plan), plan.diskGb ? plan.diskGb + " GB disk" : null, plan.priceMonthly ? plan.priceMonthly + "/month" : null].filter(Boolean).join(" · ");
}

function DataRows({ items, kind }) {
  if (!items?.length) return <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">The provider returned no {kind}.</p>;
  return <div className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
    {items.map(item => <div key={item.id} className="flex flex-col gap-1 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-sm font-semibold text-slate-900">{item.name}</span>
      <span className="break-words text-xs text-slate-500 sm:text-right">{kind === "regions" ? item.id : formatPlan(item)}</span>
    </div>)}
  </div>;
}

function ProviderMark({ name }) {
  const letter = name === "DigitalOcean" ? "D" : name === "Hetzner Cloud" ? "H" : "V";
  return <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100 text-sm font-extrabold text-slate-800">{letter}</span>;
}

export default function DeployWizard() {
  const [capabilities, setCapabilities] = useState(null);
  const [providers, setProviders] = useState([]);
  const [selected, setSelected] = useState(null);
  const [token, setToken] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [capsResponse, providerResponse] = await Promise.all([
          fetch("/api/deployment/capabilities", { cache: "no-store" }),
          fetch("/api/providers", { cache: "no-store" })
        ]);
        const [caps, providerData] = await Promise.all([capsResponse.json(), providerResponse.json()]);
        if (!active) return;
        setCapabilities(caps);
        setProviders(providerData.providers || []);
      } catch (cause) {
        if (active) setError("The deployment service could not be reached. " + (cause.message || ""));
      }
    };

    load();
    const stream = new EventSource("/api/live");
    stream.addEventListener("readiness", event => {
      if (!active) return;
      setLive(true);
      try { setCapabilities(JSON.parse(event.data)); } catch { setLive(false); }
    });
    stream.onerror = () => { if (active) setLive(false); };
    return () => { active = false; stream.close(); };
  }, []);

  const connect = provider => {
    setSelected(provider);
    setToken("");
    setResult(null);
    setError("");
  };

  async function verify(event) {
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
      setError(cause.message || "Provider verification failed.");
    } finally {
      setToken("");
      setLoading(false);
    }
  }

  const providerCount = useMemo(() => providers.filter(provider => provider.accountInspection).length, [providers]);
  const canProvision = Boolean(capabilities?.provisioningEnabled);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_330px]">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-6 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">Step 01 · Infrastructure</p>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-950">Select your cloud provider</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Connect only the provider you want to use. We verify your account and retrieve its live server catalogue.</p>
            </div>
            <LiveIndicator />
          </div>
          <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 rounded-xl bg-slate-50 py-3 text-center">
            <div><p className="text-lg font-bold text-slate-950">{providerCount}</p><p className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Integrated</p></div>
            <div><p className="text-lg font-bold text-slate-950">1</p><p className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Account needed</p></div>
            <div><p className="text-lg font-bold text-slate-950">0</p><p className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">VMs created</p></div>
          </div>
        </div>

        <div className="p-5 sm:p-7">
          <div className="grid gap-3 sm:grid-cols-2">
            {providers.map(provider => {
              const active = selected?.id === provider.id;
              return (
                <button type="button" key={provider.id} aria-pressed={active} onClick={() => connect(provider)} disabled={!provider.accountInspection}
                  className={"group flex min-h-20 items-center gap-4 rounded-xl border p-4 text-left transition focus-visible:ring-4 focus-visible:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-50 " + (active ? "border-blue-500 bg-blue-50/60" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50")}>
                  <ProviderMark name={provider.name} />
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm font-semibold text-slate-900">{provider.name}</strong>
                    <small className="mt-1 block text-xs text-slate-500">{provider.accountInspection ? "Account inspection available" : "Not integrated yet"}</small>
                  </span>
                  {active ? <CheckCircle2 size={18} className="text-blue-700" /> : <ArrowRight size={16} className="text-slate-400 transition group-hover:translate-x-0.5" />}
                </button>
              );
            })}
          </div>

          {!providers.length && <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Loading the provider list…</div>}

          {selected && (
            <section className="mt-7 border-t border-slate-100 pt-6" aria-labelledby="provider-connect-title">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">Connect account</p><h3 id="provider-connect-title" className="mt-1 text-lg font-semibold text-slate-950">{selected.name}</h3></div>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setSelected(null); setToken(""); setResult(null); setError(""); }}>Change provider</Button>
              </div>
              <div className="mb-5 flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/70 p-4">
                <LockKeyhole size={17} className="mt-0.5 shrink-0 text-blue-700" />
                <p className="text-xs leading-6 text-slate-600">Use a scoped API token from this provider. Never enter your account password. The token is only used to inspect this account and is not stored.</p>
              </div>
              <form className="grid gap-4" onSubmit={verify}>
                <div className="grid gap-2">
                  <label htmlFor="provider-token" className="text-xs font-semibold text-slate-700">Provider API token</label>
                  <input id="provider-token" type="password" autoComplete="off" minLength={12} maxLength={4096} required value={token} onChange={event => setToken(event.target.value)} className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-950 outline-none placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-50" placeholder="Paste your scoped provider token" />
                  <p className="text-xs leading-5 text-slate-500">The token is sent over HTTPS and cleared from this form after the request completes.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button type="submit" disabled={loading || !token.trim()}>{loading ? "Checking account…" : "Verify account and load options"}</Button>
                  <Button type="button" variant="secondary" onClick={() => { setSelected(null); setToken(""); setResult(null); setError(""); }}>Cancel</Button>
                </div>
                {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
              </form>
            </section>
          )}

          {result && (
            <section className="mt-8 border-t border-slate-100 pt-6" aria-live="polite">
              <div className="flex flex-wrap items-center gap-3"><CheckCircle2 size={20} className="text-emerald-600" /><h3 className="text-lg font-semibold text-slate-950">{result.name} account verified</h3><Badge tone="success">Verified</Badge></div>
              <p className="mt-2 text-sm text-slate-500">{result.account?.email || result.account?.account || "Provider account authorized"} · Token cleared; not stored.</p>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Available regions</p><p className="mt-1 text-2xl font-bold text-slate-950">{result.regions?.length || 0}</p></div>
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Server plans</p><p className="mt-1 text-2xl font-bold text-slate-950">{result.plans?.length || 0}</p></div>
              </div>
              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <div><h4 className="text-sm font-semibold text-slate-900">Available regions</h4><DataRows items={result.regions} kind="regions" /></div>
                <div><h4 className="text-sm font-semibold text-slate-900">Server options</h4><DataRows items={result.plans} kind="plans" /></div>
              </div>
            </section>
          )}

          <div className="mt-7 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4" role="status" aria-live="polite">
            <AlertCircle size={18} className="mt-0.5 shrink-0 text-amber-700" />
            <p className="text-xs leading-6 text-amber-900">{capabilities?.reason || "Checking network deployment readiness…"}</p>
          </div>
        </div>
      </section>

      <aside className="space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Billing and ownership</p>
          <h3 className="mt-2 text-lg font-semibold tracking-tight text-slate-950">Your cloud account stays yours.</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">Your provider bills for compute, storage, public IP addresses, bandwidth, backups and applicable taxes. Evechain does not resell your server.</p>
          <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700" /> Provider credentials are used for account inspection, not saved by the portal.</div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Deployment readiness</p><LiveIndicator compact /></div>
          <div className="mt-4 space-y-4">
            {[
              ["Provider account checks", "Available", true],
              ["Deployment database", capabilities?.databaseReady ? "Connected" : "Checking", Boolean(capabilities?.databaseReady)],
              ["Shared Beta bootstrap", capabilities?.betaBootstrapReady ? "Configured" : "Awaiting launch", Boolean(capabilities?.betaBootstrapReady)],
              ["VM creation", capabilities?.provisioningEnabled ? "Enabled" : "Held safely", canProvision]
            ].map(([label, value, ready]) => <div key={label} className="flex items-center justify-between gap-3"><span className="text-xs text-slate-600">{label}</span><Badge tone={ready ? "success" : "warning"}>{value}</Badge></div>)}
          </div>
          <Link href="/status" className="mt-5 inline-flex items-center gap-1.5 border-t border-slate-100 pt-4 text-xs font-semibold text-blue-700 hover:text-blue-800">View full service status <ExternalLink size={13} /></Link>
        </section>
        <div className="flex items-start gap-2 px-1 text-xs leading-5 text-slate-500"><Info size={15} className="mt-0.5 shrink-0" /> Account inspection does not create a VM or charge your cloud account.</div>
      </aside>
    </div>
  );
}
