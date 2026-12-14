import { adminClient, cronAuthorized } from "../../../../lib/supabase/admin";
import { runBackup } from "../../../../lib/security/backup";

/** Tägliche Sicherung (Vercel Cron, 02:30 UTC). Aufruf nur mit „Authorization: Bearer $CRON_SECRET“. */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!cronAuthorized(request)) return new Response("Unauthorized", { status: 401 });
  const db = adminClient();
  if (!db) return Response.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY fehlt" }, { status: 500 });
  try {
    return Response.json({ ok: true, ...(await runBackup(db)) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
