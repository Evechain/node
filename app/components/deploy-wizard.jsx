"use client";
import { useEffect,useState } from "react";
import LiveIndicator from "./live-indicator";

function formatMemory(plan){
  if(plan.memoryMb) return Math.round(plan.memoryMb/1024)+" GB RAM";
  if(plan.memoryGb) return plan.memoryGb+" GB RAM";
  return "RAM not listed";
}
function DataRows({items,kind}){
  if(!items?.length) return <p className="panel-intro">The provider returned no {kind}.</p>;
  return <div className="data-list">{items.map(item=>{
    const detail=kind==="regions"?item.id:[(item.vcpus??"—")+" vCPU",formatMemory(item),item.diskGb?item.diskGb+" GB disk":null,item.priceMonthly?item.priceMonthly+"/month":null].filter(Boolean).join(" · ");
    return <div className="data-row" key={item.id}><span>{item.name}</span><span>{detail}</span></div>;
  })}</div>;
}

export default function DeployWizard(){
  const [capabilities,setCapabilities]=useState(null);
  const [providers,setProviders]=useState([]);
  const [selected,setSelected]=useState(null);
  const [token,setToken]=useState("");
  const [result,setResult]=useState(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [live,setLive]=useState(false);

  useEffect(()=>{
    let alive=true;
    const load=async()=>{
      try{
        const [capsRes,providerRes]=await Promise.all([fetch("/api/deployment/capabilities",{cache:"no-store"}),fetch("/api/providers",{cache:"no-store"})]);
        const [caps,providerData]=await Promise.all([capsRes.json(),providerRes.json()]);
        if(!alive) return;
        setCapabilities(caps);setProviders(providerData.providers||[]);
      }catch(e){if(alive)setError("The deployment service could not be reached. "+e.message);}
    };
    load();
    const stream=new EventSource("/api/live");
    stream.addEventListener("readiness",event=>{if(alive){setLive(true);try{setCapabilities(JSON.parse(event.data));}catch{}}});
    stream.onerror=()=>{if(alive)setLive(false);};
    return()=>{alive=false;stream.close();};
  },[]);

  const connect=provider=>{setSelected(provider);setToken("");setResult(null);setError("");};
  async function verify(event){
    event.preventDefault();
    if(!selected || !token.trim()) return;
    setLoading(true);setError("");setResult(null);
    try{
      const response=await fetch("/api/providers/"+encodeURIComponent(selected.id)+"/inspect",{
        method:"POST",headers:{"content-type":"application/json",accept:"application/json"},
        body:JSON.stringify({token:token.trim()}),cache:"no-store"
      });
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||"Provider account verification failed.");
      setResult(data);
    }catch(e){setError(e.message||"Provider verification failed.");}
    finally{setToken("");setLoading(false);}
  }

  return <div className="content-layout">
    <section className="panel panel-pad">
      <div className="hero-panel-head"><div><h2>Cloud providers</h2><p className="panel-intro">Connect only the provider you want to use. This checks your account and fetches its live machine catalogue.</p></div><LiveIndicator /></div>
      <div className="provider-grid">
        {providers.map(provider=><button type="button" key={provider.id} className="provider-card" aria-pressed={selected?.id===provider.id} onClick={()=>connect(provider)} disabled={!provider.accountInspection}>
          <span className="provider-emblem">{provider.name==="DigitalOcean"?"D":provider.name==="Hetzner Cloud"?"H":"V"}</span>
          <span className="provider-copy"><strong>{provider.name}</strong><small>Verify account and load options</small></span>
          <span className="provider-state">Connect</span>
        </button>)}
      </div>
      {!providers.length && <div className="status-box warning">Loading the current provider list…</div>}
      {selected && <section className="provider-connect" aria-labelledby="provider-connect-title">
        <hr style={{border:0,borderTop:"1px solid var(--line)",margin:"24px 0"}} />
        <h3 id="provider-connect-title">Connect {selected.name}</h3>
        <p className="panel-intro">Use a scoped API token from this provider. Never enter your account password. The token is used for this verification request only and is not saved.</p>
        <form className="form-stack" onSubmit={verify}>
          <div className="field"><label htmlFor="provider-token">Provider API token</label><input id="provider-token" type="password" autoComplete="off" minLength={12} maxLength={4096} required value={token} onChange={e=>setToken(e.target.value)} /><small>The token is sent over HTTPS to check access and retrieve live server options.</small></div>
          <div className="actions"><button className="button-link button-primary" type="submit" disabled={loading}>{loading?"Checking account…":"Verify account and load options"}</button><button className="button-link button-secondary" type="button" onClick={()=>{setSelected(null);setToken("");setResult(null);setError("");}}>Back to providers</button></div>
          {error && <p className="error-text" role="alert">{error}</p>}
        </form>
      </section>}
      {result && <section className="catalog-result" aria-live="polite" style={{marginTop:24}}>
        <h3>{result.name} account verified</h3>
        <p className="panel-intro">{result.account?.email || result.account?.account || "Provider account authorized"} · Your token was cleared and is not stored.</p>
        <div className="result-grid"><div className="result-stat"><small>AVAILABLE REGIONS</small><strong>{result.regions?.length||0}</strong></div><div className="result-stat"><small>SERVER PLANS</small><strong>{result.plans?.length||0}</strong></div></div>
        <h4>Regions</h4><DataRows items={result.regions} kind="regions" />
        <h4>Machine options</h4><DataRows items={result.plans} kind="plans" />
      </section>}
      <div className="status-box warning" role="status" aria-live="polite">
        {capabilities?.reason || "Checking deployment readiness…"}
      </div>
    </section>
    <aside>
      <section className="panel panel-pad side-panel"><p className="eyebrow">WHAT YOU PAY FOR</p><h3>Cloud costs stay with your provider.</h3><p className="panel-intro">Your provider bills for compute, storage, public IP addresses, bandwidth, backups and taxes where applicable. Evechain does not resell your server.</p></section>
      <section className="panel panel-pad side-panel"><p className="eyebrow">LIVE DEPLOYMENT STATE</p>
        <div className="service-list">
          <div className="service-row"><span>Provider account checks</span><strong className="service-state ok">Available</strong></div>
          <div className="service-row"><span>Deployment database</span><strong className={"service-state "+(capabilities?.databaseReady?"ok":"wait")}>{capabilities?.databaseReady?"Connected":"Checking"}</strong></div>
          <div className="service-row"><span>Shared Beta bootstrap</span><strong className="service-state wait">{capabilities?.betaBootstrapReady?"Configured":"Awaiting launch"}</strong></div>
          <div className="service-row"><span>VM creation</span><strong className="service-state wait">{capabilities?.provisioningEnabled?"Enabled":"Held"}</strong></div>
        </div>
        <p className="panel-intro">We will not create a paid VM until the complete Beta bootstrap and automatic provider deployment have passed acceptance.</p>
        <a href="/status">View service status →</a>
      </section>
    </aside>
  </div>;
}
