import { adminClient } from "../../../../lib/supabase/admin";
import { getVapidKeys } from "../../../../lib/push/server";

export const dynamic = "force-dynamic";

/** Öffentlicher Push-Schlüssel für den Browser (der private bleibt in der Datenbank). */
export async function GET() {
  const db = adminClient();
  if (!db) return Response.json({ error: "Push ist auf dem Server noch nicht eingerichtet." }, { status: 503 });
  try {
    const { publicKey } = await getVapidKeys(db);
    return Response.json({ publicKey }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Fehler" }, { status: 500 });
  }
}
