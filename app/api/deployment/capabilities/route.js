import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities } from "../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest } from "../../../../lib/account-auth.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request) {
  try {
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({error:"Account service is unavailable."},{status:503,headers:{"Cache-Control":"no-store"}});
    if(!await getAccountFromRequest(env.DB,request)) return Response.json({error:"Sign in to Evechain to continue."},{status:401,headers:{"Cache-Control":"no-store"}});
    const data=await deploymentCapabilities(env);
    return Response.json(data,{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  } catch(error) {
    return Response.json({ready:false,databaseReady:false,betaBootstrapReady:false,provisioningEnabled:false,providers:[],code:"SERVICE_STATUS_UNAVAILABLE",reason:error.message||"The deployment service could not be checked."},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
