import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady } from "../../../../../lib/account-auth.mjs";
import { completeContactVerification } from "../../../../../lib/account-integrations.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

async function readBody(request) {
  const raw=await request.text();
  if(raw.length>8192) throw Object.assign(new Error("Request body is too large."),{status:413});
  try { return JSON.parse(raw||"{}"); }
  catch { throw Object.assign(new Error("Request body must be valid JSON."),{status:400}); }
}
export async function POST(request) {
  try {
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({error:"Account verification is not initialized."},{status:503});
    await enforceRateLimit(request,env.DB,"account-verify-complete",8);
    const result=await completeContactVerification(env.DB,request,env,await readBody(request));
    const response=Response.json({authenticated:true,account:result.account},{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    response.headers.set("Set-Cookie",result.cookie);
    return response;
  } catch(error) {
    const message=error.message||"Could not verify this code.";
    const status=error.status||(/Too many requests/i.test(message)?429:400);
    return Response.json({error:message},{status,headers:{"Cache-Control":"no-store"}});
  }
}
