import { adminClient, currentUser } from "../../../../lib/supabase/admin";

const AGENTUR = (process.env.AGENTUR_URL || "https://agentur-herzblutmadls.com").replace(/\/$/, "");

/** Freigegebenes Eventfoto (Haken „auch bei der Agentur“) an die Agentur geben oder dort entfernen. Nur Plattform-Admins. */
export async function POST(req: Request) {
  const { user, isAdmin } = await currentUser();
  if (!user || !isAdmin) return Response.json({ error: "Kein Plattform-Admin-Zugriff." }, { status: 403 });
  const secret = process.env.HOD_AGENTUR_SECRET, db = adminClient();
  if (!secret || !db) return Response.json({ error: "Agentur-Verbindung ist nicht eingerichtet." }, { status: 503 });
  const b = (await req.json().catch(() => null)) as { id?: string; loeschen?: boolean } | null;
  if (!b?.id) return Response.json({ error: "id fehlt" }, { status: 400 });
  const { data: e } = await db.from("event_photos").select("*").eq("id", b.id).maybeSingle();
  if (!e) return Response.json({ error: "Foto nicht gefunden" }, { status: 404 });
  const zeigen = !b.loeschen && e.auch_agentur && e.status === "frei";
  if (!zeigen && !e.agentur_synced) return Response.json({ ok: true, agentur: false });
  const r = await fetch(`${AGENTUR}/api/hod/eventfoto/`, {
    method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ hod_user_id: e.owner_id, url: e.image_url, caption: [e.event_name, e.caption].filter(Boolean).join(" · "), loeschen: !zeigen }),
  });
  if (zeigen && r.status === 404) return Response.json({ ok: true, agentur: false, hinweis: "Member hat kein Agentur-Konto" });
  if (!r.ok) return Response.json({ error: `Agentur antwortet ${r.status}` }, { status: 502 });
  if (!b.loeschen) await db.from("event_photos").update({ agentur_synced: zeigen }).eq("id", e.id);
  return Response.json({ ok: true, agentur: zeigen });
}
