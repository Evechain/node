import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady } from "../../../../../lib/account-auth.mjs";
import { handleTelegramWebhook, verifyTelegramWebhookSecret } from "../../../../../lib/account-integrations.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(request) {
  try {
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({ok:false},{status:503});
    if(!await verifyTelegramWebhookSecret(request,env)) return Response.json({ok:false},{status:401});
    const raw=await request.text();
    if(raw.length>16384) return Response.json({ok:false},{status:413});
    let update;
    try { update=JSON.parse(raw||"{}"); }
    catch { return Response.json({ok:false},{status:400}); }
    await handleTelegramWebhook(env.DB,env,update);
    return Response.json({ok:true},{headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({ok:false},{status:500});
  }
}
