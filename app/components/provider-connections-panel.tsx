"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, Unplug } from "lucide-react";
import ProviderLogo from "./provider-logo";
import { Button } from "./ui/button";
import OperationOverlay from "./operation-overlay";

type ConnectedProvider = {
  id: string;
  name: string;
  connection?: {
    accountLabel?: string | null;
    connectedAt?: number;
    verifiedAt?: number;
  } | null;
};

export default function ProviderConnectionsPanel() {
  const [providers, setProviders] = useState<ConnectedProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/providers", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Connected providers could not be loaded.");
      setProviders((Array.isArray(data.providers) ? data.providers : []).filter((provider: ConnectedProvider & { connected?: boolean }) => provider.connected));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Connected providers could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function disconnect(provider: ConnectedProvider) {
    setBusy(provider.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/providers/" + encodeURIComponent(provider.id) + "/connection", {
        method: "DELETE",
        headers: { accept: "application/json" },
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Provider disconnect failed.");
      setProviders(current => current.filter(item => item.id !== provider.id));
      window.dispatchEvent(new Event("evechain-provider-connections-changed"));
      setNotice("I've disconnected " + provider.name + " from your account.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Provider disconnect failed.");
    } finally {
      setBusy(null);
    }
  }

  return <>
    <OperationOverlay
      status={busy ? "running" : error ? "error" : notice ? "success" : null}
      title={busy ? "Disconnecting provider" : error ? "Provider connection unavailable" : "Provider disconnected"}
      message={busy
        ? "I'm removing this provider connection from your account and refreshing your workspace."
        : error || notice}
      onDismiss={() => {
        setError("");
        setNotice("");
      }}
    />
    <section className="mb-10 border-y border-slate-200 py-6" aria-labelledby="connected-providers-title">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Your workspace</p>
        <h2 id="connected-providers-title" className="mt-2 text-lg font-semibold tracking-tight text-slate-950">Connected provider accounts</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">These connections belong to your Evechain account and remain available when you sign out and return.</p>
        {loading ? <p className="mt-2 inline-flex items-center gap-1.5 text-[10px] text-slate-400" role="status"><LoaderCircle size={11} className="animate-spin"/> Loading connected accounts…</p> : null}
      </div>
      <Link href="/providers" className="text-xs font-semibold text-blue-700 hover:text-blue-900">Connect another provider</Link>
    </div>

    {!loading && providers.length ? <div className="mt-4 divide-y divide-slate-200 border-t border-slate-100">
      {providers.map(provider => <div key={provider.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <ProviderLogo id={provider.id} name={provider.name} size={25}/>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
              {provider.name}<span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700"><CheckCircle2 size={12}/> Connected</span>
            </p>
            <p className="mt-1 break-all text-xs text-slate-500">{provider.connection?.accountLabel || "Provider account verified"}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href={"/deploy?provider=" + encodeURIComponent(provider.id) + "#provider-connection"} className="text-xs font-semibold text-blue-700 hover:text-blue-900">Manage connection</Link>
          <Button type="button" size="sm" variant="secondary" disabled={busy === provider.id} onClick={() => disconnect(provider)}>
            <Unplug size={13}/>{busy === provider.id ? "Disconnecting…" : "Disconnect"}
          </Button>
        </div>
      </div>)}
    </div> : !loading ? <div className="mt-4 flex items-start gap-3 border-t border-slate-100 py-4 text-xs leading-5 text-slate-500">
      <CircleAlert size={15} className="mt-0.5 shrink-0"/>
      <p>No provider accounts are connected yet. Connections you verify will appear here and across your workspace.</p>
    </div> : null}
    </section>
  </>;
}
