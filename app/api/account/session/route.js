import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, destroyAccountSession, getAccountFromRequest, getAccountSessionFromRequest } from "../../../../lib/account-auth.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request) {
  try {
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return Response.json({authenticated:false,available:false},{status:503,headers:{"Cache-Control":"no-store"}});
    const {account,cookie}=await getAccountSessionFromRequest(env.DB,request);
    const response=Response.json({authenticated:Boolean(account),account},{headers:{"Cache-Control":"no-store"}});
    if(cookie) response.headers.set("Set-Cookie",cookie);
    return response;
  } catch(error) {
    return Response.json({authenticated:false,available:false,error:error.message},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
export async function DELETE(request) {
  try {
    const {env}=getCloudflareContext();
    const cookie=await destroyAccountSession(env.DB,request);
    const response=Response.json({authenticated:false},{headers:{"Cache-Control":"no-store"}});
    response.headers.set("Set-Cookie",cookie);
    return response;
  } catch(error) {
    return Response.json({error:error.message||"Sign out failed."},{status:error.status||400});
  }
}
