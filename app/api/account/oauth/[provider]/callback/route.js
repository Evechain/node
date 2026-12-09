import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, getAccountFromRequest } from "../../../../../../lib/account-auth.mjs";
import { finishOAuth } from "../../../../../../lib/account-integrations.mjs";
import {
  findGitHubCodespacesOAuthState,
  finishGitHubCodespacesOAuth
} from "../../../../../../lib/github-codespaces.mjs";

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
  let provider="github";
  try {
    const resolved=await params;
    provider=resolved.provider;
    if(provider!=="github"&&provider!=="google") return new Response("Unsupported sign-in provider.",{status:404});
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return new Response("Account identity storage is not initialized.",{status:503});
    if (provider === "github" && await findGitHubCodespacesOAuthState(env.DB, request)) {
      const account = await getAccountFromRequest(env.DB, request);
      if (!account) throw new Error("Sign in to Evechain before connecting GitHub Codespaces.");
      const result = await finishGitHubCodespacesOAuth(env.DB, request, env, account.id);
      const origin = String(env.PUBLIC_APP_URL || new URL(request.url).origin);
      return redirectResponse(
        new URL("/deploy?provider=github-codespaces#provider-connection", origin).toString(),
        [result.clearCookie]
      );
    }
    const result=await finishOAuth(env.DB,request,env,provider);
    const origin=String(env.PUBLIC_APP_URL||new URL(request.url).origin);
    return redirectResponse(new URL("/",origin).toString(), [result.clearCookie, result.cookie]);
  } catch(error) {
    const message=String(error?.message || "Sign-in could not be completed.").slice(0, 240);
    console.error("Evechain OAuth callback failed", { provider, message });
    const origin=new URL(request.url).origin;
    const destination=new URL("/",origin);
    destination.searchParams.set("auth_error",message);
    const clearCookie="evechain_oauth_"+provider+"_state=; HttpOnly; SameSite=Lax; Path=/api/account/oauth/"+provider+"/callback; Max-Age=0; Secure";
    const clearCodespacesCookie="evechain_github_codespaces_state=; HttpOnly; SameSite=Lax; Path=/api/account/oauth/github/callback; Max-Age=0; Secure";
    return redirectResponse(destination.toString(), [clearCookie, clearCodespacesCookie]);
  }
}
