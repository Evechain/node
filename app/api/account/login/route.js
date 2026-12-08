import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, loginAccount } from "../../../../lib/account-auth.mjs";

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
    await enforceRateLimit(request,env.DB,"account-login",10);
    const result=await loginAccount(env.DB,request,await readBody(request));
    const response=Response.json({authenticated:true,account:result.account},{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    response.headers.set("Set-Cookie",result.cookie);
    return response;
  } catch(error) {
    const message=error.message||"Sign in failed.";
    return Response.json({error:message},{status:error.status||(/Too many requests/i.test(message)?429:400),headers:{"Cache-Control":"no-store"}});
  }
}
