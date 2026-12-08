import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities } from "../../../lib/deployment-runtime.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST() {
  try {
    const {env}=getCloudflareContext();
    const state=await deploymentCapabilities(env);
    if(!state.provisioningEnabled) {
      return Response.json({
        accepted:false,
        code:state.code,
        error:"No server was created and no cloud charges were made. "+state.reason
      },{status:503,headers:{"Cache-Control":"no-store"}});
    }
    // Intentionally fail closed until provider create/get/delete adapters and the
    // one-time VM bootstrap path pass an actual end-to-end acceptance test.
    return Response.json({
      accepted:false,
      code:"VM_PROVISIONING_NOT_ACCEPTED",
      error:"Provider VM creation is not enabled in this deployment environment."
    },{status:503,headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    return Response.json({accepted:false,code:"DEPLOYMENT_CHECK_FAILED",error:error.message||"Deployment could not be checked."},{status:503});
  }
}
