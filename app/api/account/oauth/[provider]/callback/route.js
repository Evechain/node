import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady } from "../../../../../../lib/account-auth.mjs";
import { finishOAuth } from "../../../../../../lib/account-integrations.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request,{params}) {
  let provider="github";
  try {
    const resolved=await params;
    provider=resolved.provider;
    if(provider!=="github"&&provider!=="google") return new Response("Unsupported sign-in provider.",{status:404});
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return new Response("Account identity storage is not initialized.",{status:503});
    const result=await finishOAuth(env.DB,request,env,provider);
    const origin=String(env.PUBLIC_APP_URL||new URL(request.url).origin);
    const response=Response.redirect(new URL("/",origin),302);
    response.headers.append("Set-Cookie",result.clearCookie);
    response.headers.append("Set-Cookie",result.cookie);
    response.headers.set("Cache-Control","no-store");
    return response;
  } catch(error) {
    const message=error.message||"Sign-in could not be completed.";
    const origin=new URL(request.url).origin;
    const response=Response.redirect(new URL("/?auth_error="+encodeURIComponent(message),origin),302);
    response.headers.append("Set-Cookie","evechain_oauth_"+provider+"_state=; HttpOnly; SameSite=Lax; Path=/api/account/oauth/"+provider+"/callback; Max-Age=0; Secure");
    response.headers.set("Cache-Control","no-store");
    return response;
  }
}
