"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";

export default function HomeAvailability() {
  const [data, setData] = useState(null);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const source = new EventSource("/api/live");
    source.addEventListener("readiness", event => {
      try { setData(JSON.parse(event.data)); setConnected(true); }
      catch { setConnected(false); }
    });
    source.onerror = () => setConnected(false);
    return () => source.close();
  }, []);

  const enabled = Boolean(data?.provisioningEnabled);
  return (
    <div className="mt-7 rounded-2xl border border-white/15 bg-white/5 p-4">
      <div className="flex items-start gap-3">
        <span className={"mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl " + (enabled ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>
          {enabled ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-white">{enabled ? "Automated deployment is enabled" : "Provider account checks are available"}</p>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-200">{connected ? "Live" : "Connecting"}</span>
          </div>
          <p className="mt-1.5 text-xs leading-6 text-slate-300">{enabled ? "The deployment service reports that automated provisioning is enabled." : "You can verify a supported cloud account and inspect live server options. Creating a billable VM remains locked until shared Beta deployment is fully verified."}</p>
        </div>
      </div>
    </div>
  );
}
