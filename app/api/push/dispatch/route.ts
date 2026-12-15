import { timingSafeEqual } from "node:crypto";
import { adminClient } from "../../../../lib/supabase/admin";
import { sendPushToUser } from "../../../../lib/push/server";

export const dynamic = "force-dynamic";

/**
 * Wird von der Datenbank aufgerufen, sobald eine neue Mitteilung entsteht (pg_net),
 * und jede Minute zum Nachholen (pg_cron). Geschützt durch ein Token, das nur in der Datenbank liegt.
 */
export async function POST(request: Request) {
  const db = adminClient();
  if (!db) return new Response("Push nicht eingerichtet", { status: 503 });
  const { data: tokenRow } = await db.from("private_settings").select("value").eq("key", "push_dispatch_token").maybeSingle();
  const expected = tokenRow?.value ? `Bearer ${tokenRow.value}` : "";
  const given = request.headers.get("authorization") ?? "";
  const ok = expected.length > 0 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return new Response("Unauthorized", { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { id?: string };
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  const { data: rows, error } = await db.rpc("claim_push_notifications", { p_id: id, p_limit: id ? 1 : 100 });
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });

  let sent = 0;
  for (const n of (rows ?? []) as { id: string; recipient_id: string; title: string; body: string; target_path: string | null }[]) {
    const r = await sendPushToUser(db, n.recipient_id, { title: n.title, body: n.body, url: n.target_path ?? "/benachrichtigungen", tag: n.id });
    sent += r.sent;
  }
  return Response.json({ ok: true, notifications: rows?.length ?? 0, sent });
}
