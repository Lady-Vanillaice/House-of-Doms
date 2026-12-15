import { adminClient, currentUser } from "../../../../lib/supabase/admin";
import { syncNewsMitAgentur } from "../../../../lib/neuigkeiten/agentur";

/** Gleicht eine Neuigkeit mit der Agentur ab: veröffentlichen, aktualisieren oder entfernen. Nur Plattform-Admins. */
export async function POST(req: Request) {
  const { user, isAdmin } = await currentUser();
  if (!user || !isAdmin) return Response.json({ error: "Kein Plattform-Admin-Zugriff." }, { status: 403 });
  const db = adminClient();
  if (!process.env.HOD_AGENTUR_SECRET || !db) return Response.json({ error: "Agentur-Verbindung ist nicht eingerichtet." }, { status: 503 });
  const b = (await req.json().catch(() => null)) as { id?: string; loeschen?: boolean } | null;
  if (!b?.id) return Response.json({ error: "id fehlt" }, { status: 400 });
  const { data: n, error } = await db.from("platform_news").select("*").eq("id", b.id).maybeSingle();
  if (error || !n) return Response.json({ error: "Neuigkeit nicht gefunden" }, { status: 404 });
  const r = await syncNewsMitAgentur(db, n, !!b.loeschen);
  if (r.error) return Response.json({ error: r.error }, { status: 502 });
  return Response.json({ ok: true, agentur: r.agentur });
}
