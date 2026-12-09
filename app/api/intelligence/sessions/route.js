import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4_096;
const MAX_QUERY_LENGTH = 4_000;

async function aiSchemaReady(db) {
  try {
    const result = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('eve_ai_conversations','eve_ai_messages')"
    ).all();
    const names = new Set((result.results || []).map(row => row.name));
    return names.has("eve_ai_conversations") && names.has("eve_ai_messages");
  } catch {
    return false;
  }
}

function cleanText(value, maximum) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .trim()
    .slice(0, maximum);
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return Response.json({ error: "Search is too large." }, { status: 413 });
    }

    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) {
      return Response.json({ error: "The Evechain account service is unavailable." }, { status: 503 });
    }
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) {
      return Response.json({ error: "Sign in to Evechain to save search history." }, { status: 401 });
    }
    if (!await aiSchemaReady(env.DB)) {
      return Response.json({ error: "Eve Intelligence history storage is not ready." }, { status: 503 });
    }

    let body;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
        return Response.json({ error: "Search is too large." }, { status: 413 });
      }
      body = JSON.parse(raw);
    } catch {
      return Response.json({ error: "The search could not be read." }, { status: 400 });
    }

    const query = cleanText(body?.query, MAX_QUERY_LENGTH);
    if (query.length < 1 || query.length > MAX_QUERY_LENGTH) {
      return Response.json({ error: "Enter a search between 1 and 4,000 characters." }, { status: 400 });
    }

    const rate = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM eve_ai_messages WHERE account_id=? AND role='user' AND created_at>?"
    ).bind(account.id, Date.now() - 60_000).first();
    if (Number(rate?.count || 0) >= 12) {
      return Response.json({ error: "You have saved several searches in a short period. Try again shortly." }, { status: 429 });
    }

    const now = Date.now();
    const conversationId = crypto.randomUUID();
    const title = query.slice(0, 64) || "Search";
    await env.DB.prepare(
      "INSERT INTO eve_ai_conversations(id,account_id,title,created_at,updated_at) VALUES(?,?,?,?,?)"
    ).bind(conversationId, account.id, title, now, now).run();
    await env.DB.prepare(
      "INSERT INTO eve_ai_messages(id,conversation_id,account_id,role,content,provider,model,created_at) VALUES(?,?,?,?,?,?,?,?)"
    ).bind(crypto.randomUUID(), conversationId, account.id, "user", query, null, null, now).run();

    return Response.json({ conversationId, title, createdAt: now }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    const status = Number(error?.status) || 503;
    return Response.json({
      error: status >= 400 && status < 500 ? error.message : "Eve could not save this search to history."
    }, { status: status >= 400 && status < 500 ? status : 503 });
  }
}
