"use client";
import { useEffect,useState } from "react";
import LiveIndicator from "./live-indicator";

export default function ServiceStatus(){
  const [data,setData]=useState(null);
  const [connected,setConnected]=useState(false);
  const [last,setLast]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      try{const response=await fetch("/api/deployment/capabilities",{cache:"no-store"});const value=await response.json();if(!response.ok)throw new Error(value.reason||"Status request failed.");if(active){setData(value);setLast(new Date().toLocaleTimeString());setError("");}}
      catch(e){if(active)setError(e.message);}
    };
    load();
    const source=new EventSource("/api/live");
    source.addEventListener("readiness",event=>{if(active){try{setData(JSON.parse(event.data));setLast(new Date().toLocaleTimeString());setError("");setConnected(true);}catch{}}});
    source.onerror=()=>{if(active)setConnected(false);};
    return()=>{active=false;source.close();};
  },[]);
  const rows=[
    ["Deployment database",data?.databaseReady?"Connected":"Not ready",data?.databaseReady],
    ["Provider account checks","Available",true],
    ["Canonical Beta bootstrap",data?.betaBootstrapReady?"Configured":"Awaiting independent launch",data?.betaBootstrapReady],
    ["Cloud VM creation",data?.provisioningEnabled?"Enabled":"Not enabled",data?.provisioningEnabled]
  ];
  return <section className="panel panel-pad" style={{maxWidth:780,marginBottom:70}}>
    <div className="hero-panel-head"><div><h2>Current service checks</h2><p className="panel-intro">Updated {last||"when the first status event arrives"}</p></div><LiveIndicator /></div>
    <div className="service-list">{rows.map(([label,value,ok])=><div className="service-row" key={label}><span>{label}</span><strong className={"service-state "+(ok?"ok":"wait")}>{value}</strong></div>)}</div>
    {error&&<div className="status-box error" role="alert">{error}</div>}
    {data&&<div className="status-box warning">{data.reason}</div>}
    <p className="panel-intro">The status stream refreshes automatically every five seconds. You do not need to reload this page.</p>
    {!connected&&<p className="panel-intro">Reconnecting to live updates…</p>}
  </section>;
}
