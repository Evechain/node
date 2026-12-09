import { getCloudflareContext } from "@opennextjs/cloudflare";
import { inspectProvider } from "../../../../../lib/cloud-providers.mjs";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { saveProviderConnection } from "../../../../../lib/provider-connections.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

async function readLimitedJson(request,limit) {
  const contentLength=Number(request.headers.get("content-length")||0);
  if(Number.isFinite(contentLength)&&contentLength>limit) throw Object.assign(new Error("Request body is too large."),{status:413});
  if(!request.body) throw Object.assign(new Error("Request body is required."),{status:400});
  const reader=request.body.getReader();
  const chunks=[];
  let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>limit) { await reader.cancel(); throw Object.assign(new Error("Request body is too large."),{status:413}); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(total);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}
  catch{throw Object.assign(new Error("Request body must be valid JSON."),{status:400});}
}

export async function POST(request,{params}) {
  try {
    requireSameOrigin(request);
    const {provider}=await params;
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({error:"Account service is unavailable."},{status:503});
    const account=await getAccountFromRequest(env.DB,request);
    if(!account) return Response.json({error:"Sign in to Evechain to inspect a provider account."},{status:401});
    await enforceRateLimit(request,env.DB,"provider-inspect",8);
    const body=await readLimitedJson(request,24576);
    const credentials=body.credentials??body.token;
    if(typeof credentials!=="string"||credentials.length<8||credentials.length>16384)
      return Response.json({error:"Enter the provider credentials shown in the connection instructions."},{status:400});
    const apiVersion = provider === "daytona" && (body.apiVersion === "v0" || body.apiVersion === "v2")
      ? body.apiVersion
      : undefined;
    const result=await inspectProvider(provider,credentials,{apiVersion});
    const connection=await saveProviderConnection(
      env.DB,env,account.id,provider,credentials,result.account,result.catalogMode,result.apiVersion
    );
    return Response.json({...result,connection},{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  } catch(error) {
    const message=error.message||"Could not verify the cloud account.";
    const status=error.status||(/Too many requests/i.test(message)?429:/database.*unavailable/i.test(message)?503:/not supported/i.test(message)?400:422);
    return Response.json({error:message},{status,headers:{"Cache-Control":"no-store"}});
  }
}
