import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities } from "../../../lib/deployment-runtime.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const encoder=new TextEncoder();

export async function GET(request) {
  let timer=null;
  let closed=false;
  let busy=false;
  let controllerRef=null;
  const stop=()=>{
    closed=true;
    if(timer) clearInterval(timer);
    try { controllerRef?.close(); } catch {}
  };
  const stream=new ReadableStream({
    start(controller) {
      controllerRef=controller;
      const send=async()=>{
        if(closed || busy) return;
        busy=true;
        try {
          const {env}=getCloudflareContext();
          const state=await deploymentCapabilities(env);
          controller.enqueue(encoder.encode("event: readiness\ndata: "+JSON.stringify(state)+"\n\n"));
        } catch(error) {
          controller.enqueue(encoder.encode("event: service-error\ndata: "+JSON.stringify({reason:error.message || "Live status unavailable"})+"\n\n"));
        } finally { busy=false; }
      };
      void send();
      timer=setInterval(()=>void send(),5000);
      request.signal.addEventListener("abort",stop,{once:true});
    },
    cancel(){stop();}
  });
  return new Response(stream,{headers:{
    "Content-Type":"text/event-stream; charset=utf-8",
    "Cache-Control":"no-cache, no-transform",
    "Connection":"keep-alive",
    "X-Accel-Buffering":"no"
  }});
}
