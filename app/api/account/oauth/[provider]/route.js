import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady } from "../../../../../lib/account-auth.mjs";
import { beginOAuth } from "../../../../../lib/account-integrations.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

function redirectResponse(location, cookies = []) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store"
  });
  const cookieValues = Array.isArray(cookies) ? cookies : (typeof cookies === "string" ? [cookies] : []);
  for (let index = 0; index < cookieValues.length; index += 1) {
    const cookie = cookieValues[index];
    if (typeof cookie === "string" && cookie.length > 0) headers.append("Set-Cookie", cookie);
  }
  return new Response(null, { status: 302, headers });
}

export async function GET(request,{params}) {
  try {
    const {provider}=await params;
    if(provider!=="github"&&provider!=="google") return new Response("Unsupported sign-in provider.",{status:404});
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return new Response("Account identity storage is not initialized.",{status:503});
    await enforceRateLimit(request,env.DB,"account-oauth-"+provider,12);
    const result=await beginOAuth(env.DB,request,env,provider);
    return redirectResponse(result.url, [result.cookie]);
  } catch(error) {
    const message=String(error?.message || "Could not start sign in.").slice(0, 240);
    console.error("Evechain OAuth start failed", { provider: request.url.split("/").at(-1), message });
    const destination=new URL("/",request.url);
    destination.searchParams.set("auth_error",message);
    return redirectResponse(destination.toString());
  }
}
