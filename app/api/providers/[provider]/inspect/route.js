import { getCloudflareContext } from "@opennextjs/cloudflare";
import { inspectProvider } from "../../../../../lib/cloud-providers.mjs";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request,{params}) {
  try {
    const {provider}=await params;
    const {env}=getCloudflareContext();
    await enforceRateLimit(request,env.DB,"provider-inspect",8);
    const contentLength=Number(request.headers.get("content-length") || 0);
    if(contentLength>8192) return Response.json({error:"Request body is too large."},{status:413});
    const body=await request.json();
    const result=await inspectProvider(provider,body.token);
    return Response.json(result,{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  } catch(error) {
    const message=error.message || "Could not verify the cloud account.";
    const status=/Too many requests/i.test(message)?429:/database.*unavailable/i.test(message)?503:/not supported/i.test(message)?400:422;
    return Response.json({error:message},{status,headers:{"Cache-Control":"no-store"}});
  }
}
