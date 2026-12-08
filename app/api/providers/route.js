import { listProviders } from "../../../lib/cloud-providers.mjs";
export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json({providers:listProviders().map(provider=>({...provider,accountInspection:true,serverProvisioning:false}))},{headers:{"Cache-Control":"no-store"}});
}
