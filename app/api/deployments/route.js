import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities } from "../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest } from "../../../lib/account-auth.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(request) {
  try {
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({accepted:false,code:"ACCOUNT_SERVICE_UNAVAILABLE",error:"Account service is not initialized."},{status:503});
    if(!await getAccountFromRequest(env.DB,request)) return Response.json({accepted:false,code:"AUTHENTICATION_REQUIRED",error:"Sign in to Evechain before requesting a deployment."},{status:401});
    const state=await deploymentCapabilities(env);
    if(!state.provisioningEnabled) return Response.json({
      accepted:false,code:state.code,
      error:"No server was created and no cloud charges were made. "+state.reason
    },{status:503,headers:{"Cache-Control":"no-store"}});
    return Response.json({accepted:false,code:"VM_PROVISIONING_NOT_ACCEPTED",error:"Provider VM creation is not enabled in this deployment environment."},{status:503});
  } catch(error) {
    return Response.json({accepted:false,code:"DEPLOYMENT_CHECK_FAILED",error:error.message||"Deployment could not be checked."},{status:503});
  }
}
