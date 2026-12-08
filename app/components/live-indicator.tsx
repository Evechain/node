"use client";

import { useEffect, useState } from "react";
import { Badge } from "./ui/badge";

export default function LiveIndicator({ compact = false }) {
  const [state, setState] = useState("connecting");
  useEffect(() => {
    const stream = new EventSource("/api/live");
    stream.addEventListener("readiness", () => setState("live"));
    stream.onerror = () => setState("reconnecting");
    return () => stream.close();
  }, []);
  const tone = state === "live" ? "success" : state === "reconnecting" ? "warning" : "neutral";
  const label = state === "live" ? "Live" : state === "reconnecting" ? "Reconnecting" : "Connecting";
  return <Badge tone={tone} className="normal-case tracking-normal"><span className={"size-1.5 rounded-full " + (state === "live" ? "bg-emerald-500" : state === "reconnecting" ? "bg-amber-500" : "bg-slate-400")} />{compact ? label : label + " updates"}</Badge>;
}
