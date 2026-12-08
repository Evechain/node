import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities } from "../../../../lib/deployment-runtime.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { env } = getCloudflareContext();
    const data = await deploymentCapabilities(env);
    return Response.json(data,{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  } catch (error) {
    return Response.json({ready:false,databaseReady:false,betaBootstrapReady:false,provisioningEnabled:false,providers:[],code:"SERVICE_STATUS_UNAVAILABLE",reason:error.message || "The deployment service could not be checked."},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
