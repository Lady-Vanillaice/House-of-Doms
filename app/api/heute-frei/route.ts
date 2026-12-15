// „Heute frei“ (Wunsch 15.12., übernommen von der Agentur): eigene Freimeldung setzen/entfernen.
// Mit Agentur-Haken wird die Meldung zusätzlich an agentur-herzblutmadls.com übertragen.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../lib/supabase/server";

export const dynamic = "force-dynamic";
const AGENTUR = (process.env.AGENTUR_URL || "https://agentur-herzblutmadls.com").replace(/\/$/, "");
const FORMATE = ["studio", "online", "telefon", "hausbesuch"];
const fehler = (status: number, error: string) => NextResponse.json({ error }, { status });

async function anAgentur(body: Record<string, unknown>): Promise<string> {
  const secret = process.env.HOD_AGENTUR_SECRET;
  if (!secret) return "Agentur-Verbindung nicht eingerichtet.";
  try {
    const r = await fetch(`${AGENTUR}/api/hod/frei/`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return d?.error || `Agentur antwortet nicht (${r.status}).`;
    return d.ok ? (d.grund || "") : (d.grund || "Agentur hat die Meldung nicht übernommen.");
  } catch { return "Agentur nicht erreichbar."; }
}

async function dom() {
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) return { error: fehler(401, "Nicht angemeldet.") } as const;
  const { data: isDom } = await s.rpc("cashbook_is_dom");
  if (!isDom) return { error: fehler(403, "Nur für Members of the House.") } as const;
  return { s, user: auth.user, agentur: !!auth.user.user_metadata?.agentur?.aktiv } as const;
}

export async function GET() {
  const d = await dom(); if ("error" in d) return d.error;
  const { data } = await d.s.from("dom_free_now").select("*").eq("user_id", d.user.id).maybeSingle();
  return NextResponse.json({ eigen: data && new Date(data.free_until) > new Date() ? data : null, agentur: d.agentur, gage_cent: d.user.user_metadata?.spontan_gage_cent ?? null });
}

export async function POST(req: NextRequest) {
  const d = await dom(); if ("error" in d) return d.error;
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const von = new Date(String(b.von || "")), bis = new Date(String(b.bis || ""));
  if (Number.isNaN(von.getTime()) || Number.isNaN(bis.getTime())) return fehler(400, "Bitte Uhrzeit von und bis angeben.");
  if (bis <= von) return fehler(400, "„Bis“ muss nach „Von“ liegen.");
  if (bis.getTime() - von.getTime() > 24 * 3600_000) return fehler(400, "Höchstens 24 Stunden am Stück.");
  if (bis.getTime() < Date.now()) return fehler(400, "Dieser Zeitraum ist schon vorbei.");
  const formats = Array.isArray(b.formats) ? [...new Set(b.formats.filter((x): x is string => typeof x === "string" && FORMATE.includes(x)))] : [];
  if (!formats.length) return fehler(400, "Bitte wähle mindestens eine Art (Studio, Online, Telefon, Hausbesuch).");
  const row = { user_id: d.user.id, free_from: von.toISOString(), free_until: bis.toISOString(), formats,
    note: typeof b.note === "string" ? b.note.trim().slice(0, 200) : "", city: typeof b.city === "string" ? b.city.trim().slice(0, 80) : "", updated_at: new Date().toISOString() };
  const { error } = await d.s.from("dom_free_now").upsert(row);
  if (error) return fehler(400, error.message);
  let agentur = "";
  if (d.agentur && b.agentur !== false) {
    const gage = Math.round(Number(b.gage_euro) * 100) || null;
    if (gage) await d.s.auth.updateUser({ data: { spontan_gage_cent: gage } });
    agentur = await anAgentur({ hod_user_id: d.user.id, email: d.user.email, von: row.free_from, bis: row.free_until, gage_cent: gage });
  }
  return NextResponse.json({ ok: true, agentur: d.agentur && b.agentur !== false ? (agentur || "ok") : null });
}

export async function DELETE() {
  const d = await dom(); if ("error" in d) return d.error;
  await d.s.from("dom_free_now").delete().eq("user_id", d.user.id);
  if (d.agentur) await anAgentur({ hod_user_id: d.user.id, email: d.user.email, von: null, bis: null });
  return NextResponse.json({ ok: true });
}
