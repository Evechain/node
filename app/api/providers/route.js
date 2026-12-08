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
    const account=await getAccountFromRequest(env.DB,request);
    if(!account) return Response.json({error:"Sign in to Evechain to continue."},{status:401});
    const connections=await listProviderConnections(env.DB,account.id);
    const byProvider=new Map(connections.map(connection=>[connection.provider,connection]));
    const providers=listProviders().map(provider=>{
      const connection=byProvider.get(provider.id)||null;
      return {...provider,accountInspection:true,serverProvisioning:false,connected:Boolean(connection),connection};
    });
    return Response.json({providers,connections},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    return Response.json({error:error.message||"Provider catalogue unavailable."},{status:503});
  }
}
