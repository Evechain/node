"use client";
import { useEffect, useState } from "react";
export default function LiveIndicator() {
  const [state,setState]=useState("connecting");
  useEffect(()=>{
    const stream=new EventSource("/api/live");
    stream.addEventListener("readiness",()=>setState("live"));
    stream.onerror=()=>setState("reconnecting");
    return ()=>stream.close();
  },[]);
  return <span className={"live-indicator "+state}><i />{state==="live"?"Live updates":state==="reconnecting"?"Reconnecting":"Connecting"}</span>;
}
