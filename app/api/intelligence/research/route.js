import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../lib/account-auth.mjs";
import { researchPublicWeb } from "../../../../lib/open-web-research.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8_192;

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return Response.json({ error: "Research request is too large." }, { status: 413 });
    }

    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) {
      return Response.json({ error: "The Evechain account service is unavailable." }, { status: 503 });
    }
    if (!await getAccountFromRequest(env.DB, request)) {
      return Response.json({ error: "Sign in to Evechain before using web research." }, { status: 401 });
    }

    let body;
    try {
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
        return Response.json({ error: "Research request is too large." }, { status: 413 });
      }
      body = JSON.parse(rawBody);
    } catch {
      return Response.json({ error: "The research question could not be read." }, { status: 400 });
    }

    const query = String(body?.query || "").trim();
    if (query.length < 3 || query.length > 220 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(query)) {
      return Response.json({ error: "Enter a research question between 3 and 220 characters." }, { status: 400 });
    }

    const result = await researchPublicWeb(query);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = Number(error?.status) || 503;
    return Response.json({
      error: status >= 400 && status < 500
        ? error.message
        : "EVE could not reach its permitted public research sources. Try again or use a more specific question."
    }, { status: status >= 400 && status < 500 ? status : 503 });
  }
}
