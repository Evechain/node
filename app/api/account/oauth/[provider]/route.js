import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady } from "../../../../../lib/account-auth.mjs";
import { beginOAuth } from "../../../../../lib/account-integrations.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request,{params}) {
  try {
    const {provider}=await params;
    if(provider!=="github"&&provider!=="google") return new Response("Unsupported sign-in provider.",{status:404});
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return new Response("Account identity storage is not initialized.",{status:503});
    await enforceRateLimit(request,env.DB,"account-oauth-"+provider,12);
    const result=await beginOAuth(env.DB,request,env,provider);
    const response=Response.redirect(result.url,302);
    response.headers.set("Set-Cookie",result.cookie);
    response.headers.set("Cache-Control","no-store");
    return response;
  } catch(error) {
    const message=error.message||"Could not start sign in.";
    const response=Response.redirect(new URL("/?auth_error="+encodeURIComponent(message),request.url),302);
    response.headers.set("Cache-Control","no-store");
    return response;
  }
}
