import { adminClient, currentUser } from "../../../../lib/supabase/admin";

const AGENTUR = (process.env.AGENTUR_URL || "https://agentur-herzblutmadls.com").replace(/\/$/, "");

/** Gleicht eine Neuigkeit mit der Agentur ab: veröffentlichen, aktualisieren oder entfernen. Nur Plattform-Admins. */
export async function POST(req: Request) {
  const { user, isAdmin } = await currentUser();
  if (!user || !isAdmin) return Response.json({ error: "Kein Plattform-Admin-Zugriff." }, { status: 403 });
  const secret = process.env.HOD_AGENTUR_SECRET;
  const db = adminClient();
  if (!secret || !db) return Response.json({ error: "Agentur-Verbindung ist nicht eingerichtet." }, { status: 503 });
  const b = (await req.json().catch(() => null)) as { id?: string; loeschen?: boolean } | null;
  if (!b?.id) return Response.json({ error: "id fehlt" }, { status: 400 });
  const { data: n, error } = await db.from("platform_news").select("*").eq("id", b.id).maybeSingle();
  if (error || !n) return Response.json({ error: "Neuigkeit nicht gefunden" }, { status: 404 });

  const send = (titel: string, loeschen: boolean) =>
    fetch(`${AGENTUR}/api/hod/neuigkeit/`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ titel, text: n.body, bilder: n.image_urls || [], loeschen }),
    });

  const zeigen = !b.loeschen && n.auch_agentur && n.is_published && new Date(n.publish_at) <= new Date();
  // Alter Titel bei der Agentur weg, wenn er sich geändert hat oder der Beitrag dort nicht mehr erscheinen soll.
  if (n.agentur_titel && (!zeigen || n.agentur_titel !== n.title)) {
    const r = await send(n.agentur_titel, true);
    if (!r.ok) return Response.json({ error: `Agentur antwortet ${r.status}` }, { status: 502 });
  }
  if (zeigen) {
    const r = await send(n.title, false);
    if (!r.ok) return Response.json({ error: `Agentur antwortet ${r.status}` }, { status: 502 });
  }
  if (!b.loeschen) await db.from("platform_news").update({ agentur_titel: zeigen ? n.title : null }).eq("id", n.id);
  return Response.json({ ok: true, agentur: zeigen });
}
