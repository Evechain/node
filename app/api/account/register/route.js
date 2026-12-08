import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady } from "../../../../lib/account-auth.mjs";
import { beginEmailVerification } from "../../../../lib/account-integrations.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
async function readBody(request) {
  const raw=await request.text();
  if(raw.length>8192) throw Object.assign(new Error("Request body is too large."),{status:413});
  try { return JSON.parse(raw||"{}"); } catch { throw Object.assign(new Error("Request body must be valid JSON."),{status:400}); }
}
export async function POST(request) {
  try {
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({error:"Evechain account service is not initialized on this environment."},{status:503});
    await enforceRateLimit(request,env.DB,"account-register",5);
    const body=await readBody(request);
    const result=await beginEmailVerification(env.DB,request,env,body);
    const response=Response.json({verificationRequired:true,...result},{status:202,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    return response;
  } catch(error) {
    const message=error.message||"Account registration failed.";
    return Response.json({error:message},{status:error.status||(/Too many requests/i.test(message)?429:400),headers:{"Cache-Control":"no-store"}});
  }
}
