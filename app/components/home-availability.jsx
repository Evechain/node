"use client";
import { useEffect, useState } from "react";
export default function HomeAvailability() {
  const [message,setMessage]=useState("Checking deployment readiness…");
  const [tone,setTone]=useState("warning");
  useEffect(()=>{
    const source=new EventSource("/api/live");
    source.addEventListener("readiness",event=>{
      try {
        const data=JSON.parse(event.data);
        setMessage(data.provisioningEnabled?"Automated cloud deployment is enabled.":"Provider account checks are available. Automated VM creation is still locked, so this service will not charge your cloud account.");
        setTone(data.provisioningEnabled?"success":"warning");
      } catch { setMessage("Live deployment status is temporarily unavailable."); }
    });
    source.onerror=()=>{setMessage("Reconnecting to live deployment status…");setTone("warning");};
    return ()=>source.close();
  },[]);
  return <div className={"status-box "+tone} role="status" aria-live="polite">{message}</div>;
}
