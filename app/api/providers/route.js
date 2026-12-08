import { getCloudflareContext } from "@opennextjs/cloudflare";
import { listProviders } from "../../../lib/cloud-providers.mjs";
import { accountSchemaReady, getAccountFromRequest } from "../../../lib/account-auth.mjs";
import { listProviderConnections } from "../../../lib/provider-connections.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request) {
  try {
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({error:"Account service is unavailable."},{status:503});
    if(!await getAccountFromRequest(env.DB,request)) return Response.json({error:"Sign in to Evechain to continue."},{status:401});
    return Response.json({providers:listProviders().map(provider=>({...provider,accountInspection:true,serverProvisioning:false}))},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    return Response.json({error:error.message||"Provider catalogue unavailable."},{status:503});
  }
}
