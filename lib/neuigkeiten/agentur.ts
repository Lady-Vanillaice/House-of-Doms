import type { SupabaseClient } from "@supabase/supabase-js";

const AGENTUR = (process.env.AGENTUR_URL || "https://agentur-herzblutmadls.com").replace(/\/$/, "");

type News = { id: string; title: string; body: string; image_urls: string[] | null; is_published: boolean; publish_at: string; auch_agentur: boolean; agentur_titel: string | null };

/** Gleicht eine Neuigkeit mit der Agentur ab. Gibt einen Fehlertext zurück oder null bei Erfolg. */
export async function syncNewsMitAgentur(db: SupabaseClient, n: News, loeschen = false): Promise<{ error: string | null; agentur: boolean }> {
  const secret = process.env.HOD_AGENTUR_SECRET;
  if (!secret) return { error: "Agentur-Verbindung ist nicht eingerichtet.", agentur: false };
  const send = (titel: string, weg: boolean) =>
    fetch(`${AGENTUR}/api/hod/neuigkeit/`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ titel, text: n.body, bilder: n.image_urls || [], loeschen: weg }),
    });
  const zeigen = !loeschen && n.auch_agentur && n.is_published && new Date(n.publish_at) <= new Date();
  if (n.agentur_titel && (!zeigen || n.agentur_titel !== n.title)) {
    const r = await send(n.agentur_titel, true);
    if (!r.ok) return { error: `Agentur antwortet ${r.status}`, agentur: false };
  }
  if (zeigen) {
    const r = await send(n.title, false);
    if (!r.ok) return { error: `Agentur antwortet ${r.status}`, agentur: false };
  }
  if (!loeschen) await db.from("platform_news").update({ agentur_titel: zeigen ? n.title : null }).eq("id", n.id);
  return { error: null, agentur: zeigen };
}

/** Für den Cron: geplante Neuigkeiten, die inzwischen sichtbar sind, zur Agentur bringen. */
export async function syncFaelligeNews(db: SupabaseClient): Promise<number> {
  if (!process.env.HOD_AGENTUR_SECRET) return 0;
  const { data } = await db.from("platform_news").select("*").eq("auch_agentur", true).eq("is_published", true).lte("publish_at", new Date().toISOString()).limit(50);
  let n = 0;
  for (const row of (data ?? []) as News[]) {
    if (row.agentur_titel === row.title) continue;
    const r = await syncNewsMitAgentur(db, row);
    if (!r.error) n++;
  }
  return n;
}
