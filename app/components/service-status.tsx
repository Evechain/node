"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleAlert, Cloud, Database, ExternalLink, Server, ShieldCheck } from "lucide-react";
import LiveIndicator from "./live-indicator";
import { Badge } from "./ui/badge";
import OperationOverlay from "./operation-overlay";

function ReadinessRow({ label, description, value, ready, pending = false, icon: Icon }) {
  const tone = ready ? "success" : pending ? "neutral" : "warning";
  return (
    <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Icon size={17} /></span>
        <div><p className="text-sm font-semibold text-slate-900">{label}</p><p className="mt-1 max-w-xl text-xs leading-5 text-slate-500">{description}</p></div>
      </div>
      <Badge tone={tone} className="gap-2 sm:ml-4"><span className="size-1.5 rounded-full bg-current" />{value}</Badge>
    </div>
  );
}

export default function ServiceStatus() {
  const [data, setData] = useState(null);
  const [connected, setConnected] = useState(false);
  const [last, setLast] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const apply = value => {
      if (!active) return;
      setData(value);
      setLast(new Date().toLocaleTimeString());
      setError("");
    };
    const load = async () => {
      try {
        const response = await fetch("/api/deployment/capabilities", { cache: "no-store" });
        const value = await response.json();
        if (!response.ok) throw new Error(value.reason || "Status request failed.");
        apply(value);
      } catch (cause) {
        if (active) setError(cause.message || "Unable to read service status.");
      }
    };

    load();
    const source = new EventSource("/api/live");
    source.addEventListener("readiness", event => {
      try { apply(JSON.parse(event.data)); setConnected(true); } catch { setConnected(false); }
    });
    source.onerror = () => setConnected(false);
    return () => { active = false; source.close(); };
  }, []);

  const rows = useMemo(() => [
    { label: "Deployment database", description: "The service database used for deployment operations.", value: data?.databaseReady ? "Connected" : "Not ready", ready: Boolean(data?.databaseReady), pending: !data, icon: Database },
    { label: "Cloud provider inspection", description: "Scoped account checks and live provider catalogues for integrated providers.", value: "Available", ready: true, icon: Cloud },
    { label: "Canonical Beta genesis", description: "The four-signer genesis, verification record and approved drain policy are published in Evechain Core.", value: data?.betaGenesis?.published ? "Published · verified" : "Not published", ready: Boolean(data?.betaGenesis?.published), pending: !data, icon: ShieldCheck },
    { label: "Signed Beta launch manifest", description: "Quorum-signed discovery manifest with at least two independently operated RPC providers and two bootstrap peers.", value: data?.betaBootstrapReady ? "Configured" : "Awaiting launch package", ready: Boolean(data?.betaBootstrapReady), pending: !data, icon: ShieldCheck },
    { label: "Automated VM provisioning", description: "Provider create, inspect, configure and cleanup lifecycle for a real node.", value: data?.provisioningEnabled ? "Enabled" : "Held safely", ready: Boolean(data?.provisioningEnabled), pending: !data, icon: Server }
  ], [data]);

  return (
    <>
    <OperationOverlay
      status={error ? "error" : !data ? "running" : null}
      title={error ? "Deployment status unavailable" : "Loading deployment readiness"}
      message={error || "I'm connecting to the live deployment controller and checking the current Beta and provider readiness."}
      onDismiss={() => setError("")}
    />
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="min-w-0">
        <div className="flex flex-col gap-3 border-y border-slate-200 px-2 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div><p className="text-sm font-semibold text-slate-950">Deployment readiness</p><p className="mt-1 text-xs text-slate-500">Last update: {last || "Waiting for the first status event"}</p></div>
          <LiveIndicator />
        </div>
        <div className="divide-y divide-slate-200 px-2">{rows.map(row => <ReadinessRow key={row.label} {...row} />)}</div>
        {data?.betaGenesis?.published ? <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-emerald-950">Canonical genesis is published on Core main</p><a href={data.betaGenesis.workflowUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800">View successful assembly <ExternalLink size={11}/></a></div>
          <p className="mt-2 break-all font-mono text-[10px] leading-5 text-emerald-900">Network: {data.betaGenesis.networkId}<br/>BLAKE3: {data.betaGenesis.genesisCommitment}</p>
          <div className="mt-3 flex flex-wrap gap-3 text-[10px] font-semibold"><a href={data.betaGenesis.genesisUrl} target="_blank" rel="noreferrer" className="text-emerald-800 underline">Genesis JSON</a><a href={data.betaGenesis.verificationUrl} target="_blank" rel="noreferrer" className="text-emerald-800 underline">Verification record</a><a href={data.betaGenesis.ceremonyUrl} target="_blank" rel="noreferrer" className="text-emerald-800 underline">Signer ceremony</a></div>
        </div> : null}
        <div className="border-b border-slate-200 px-2 py-4">
          <p className="text-xs leading-6 text-slate-500" role="status" aria-live="polite">{data?.reason || "I'll keep this readiness view updated as the controller reports changes."}</p>
        </div>
      </section>

      <aside className="space-y-4">
        <section className="border-y border-slate-200 py-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Realtime connection</p>
          <div className="mt-4 flex items-center gap-3"><span className={"size-2.5 rounded-full " + (connected ? "bg-emerald-400" : "bg-amber-300")} /><strong className="text-lg font-semibold">{connected ? "Stream connected" : "Reconnecting"}</strong></div>
          <p className="mt-3 text-xs leading-6 text-slate-600">This page listens to server-sent events and refreshes automatically. You do not need to reload it.</p>
        </section>
        <section className="border-t border-slate-200 pt-5">
          <div className="flex items-center gap-2 text-blue-700"><CircleAlert size={16} /><p className="text-[10px] font-bold uppercase tracking-[0.16em]">Provisioning safety</p></div>
          <h2 className="mt-3 text-lg font-semibold tracking-tight text-slate-950">No unexpected cloud charges.</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">Account checks do not create servers. VM creation remains fail-closed until the verified shared Beta launch package and provider lifecycle pass acceptance.</p>
        </section>
      </aside>
    </div>
    </>
  );
}
