// Agentur-Konto per Haken (Wunsch 15.12.): Members of the House können sich zusätzlich bei der
// Herzblutmadls Künstleragentur (agentur-herzblutmadls.com) anmelden und dort Shows anbieten.
// Diese Route spricht serverseitig mit /api/hod/konto der Agentur (Schlüssel HOD_AGENTUR_SECRET).
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../lib/supabase/server";
import { adminClient } from "../../../lib/supabase/admin";

export const dynamic = "force-dynamic";

const AGENTUR = (process.env.AGENTUR_URL || "https://agentur-herzblutmadls.com").replace(/\/$/, "");
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.house-of-doms.com").replace(/\/$/, "");
const AGENTUR_KATEGORIEN = ["domina", "fetisch-show", "bondage-show", "sklavenversteigerung", "domina-bedienung", "fetisch-shooting"];
const STUFEN = ["soft", "medium", "intensiv"], PUBLIKUM = ["zuschauen", "mitmachen", "buehne", "sklave"];

const fehler = (status: number, error: string) => NextResponse.json({ error }, { status });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const liste = (v: unknown, erlaubt: string[]) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && erlaubt.includes(x)))] : []);

async function dom() {
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) return { error: fehler(401, "Nicht angemeldet.") } as const;
  const { data: isDom } = await s.rpc("cashbook_is_dom");
  if (!isDom) return { error: fehler(403, "Nur für Members of the House.") } as const;
  if (!auth.user.email) return { error: fehler(400, "Dein Konto hat keine E-Mail-Adresse.") } as const;
  return { s, user: auth.user } as const;
}

async function agentur(method: "GET" | "POST" | "DELETE", body?: unknown, query?: string) {
  const secret = process.env.HOD_AGENTUR_SECRET;
  if (!secret) throw new Error("Die Verbindung zur Agentur ist noch nicht eingerichtet.");
  const r = await fetch(`${AGENTUR}/api/hod/konto/${query ? `?${query}` : ""}`, {
    method, cache: "no-store",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `Agentur antwortet nicht (${r.status}).`);
  return data;
}

export async function GET() {
  const d = await dom(); if ("error" in d) return d.error;
  const meta = (d.user.user_metadata?.agentur ?? null) as Record<string, unknown> | null;
  let konto = null, hinweis = "";
  if (meta?.aktiv) {
    try { konto = (await agentur("GET", undefined, new URLSearchParams({ hod_user_id: d.user.id, email: d.user.email! }).toString())).konto; }
    catch (e) { hinweis = e instanceof Error ? e.message : "Status nicht abrufbar."; }
  }
  return NextResponse.json({ angaben: meta, konto, hinweis, kategorien: AGENTUR_KATEGORIEN });
}

export async function POST(req: NextRequest) {
  const d = await dom(); if ("error" in d) return d.error;
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const angaben = {
    aktiv: true,
    kuenstlername: str(b.kuenstlername, 60), vorname: str(b.vorname, 60), nachname: str(b.nachname, 60), telefon: str(b.telefon, 40),
    plz: str(b.plz, 10), ort: str(b.ort, 80), entfernung_km: Math.min(1000, Math.max(5, Math.round(Number(b.entfernung_km) || 100))),
    beschreibung: str(b.beschreibung, 3000), weitere: str(b.weitere, 300),
    leistungen: liste(b.leistungen, AGENTUR_KATEGORIEN), domina_stufen: liste(b.domina_stufen, STUFEN), domina_publikum: liste(b.domina_publikum, PUBLIKUM),
    einverstanden: b.einverstanden === true,
  };
  if (!angaben.einverstanden) return fehler(400, "Bitte bestätige, dass deine Angaben an die Agentur übertragen werden dürfen.");
  if (!angaben.kuenstlername) return fehler(400, "Bitte gib deinen Künstlernamen an.");
  if (!/^\d{4,5}$/.test(angaben.plz)) return fehler(400, "Bitte gib eine gültige Postleitzahl an.");
  if (!angaben.leistungen.length && !angaben.weitere) return fehler(400, "Bitte wähle mindestens eine Leistung aus.");
  const [{ data: site }, { data: det }] = await Promise.all([
    d.s.from("domina_sites").select("slug").eq("owner_id", d.user.id).maybeSingle(),
    d.s.from("profile_details").select("avatar_url").eq("user_id", d.user.id).maybeSingle(),
  ]);
  // Members werben Members: wer hat sie geworben? (Agentur ordnet sie dort derselben Domina zu)
  let geworben_von: string | undefined;
  const { data: ref } = await d.s.from("dom_referrals").select("referrer_id").eq("referred_id", d.user.id).maybeSingle();
  if (ref?.referrer_id) {
    const { data: w } = await adminClient()?.auth.admin.getUserById(ref.referrer_id) ?? { data: null };
    geworben_von = w?.user?.email ?? undefined;
  }
  try {
    const r = await agentur("POST", {
      ...(geworben_von ? { geworben_von } : {}),
      hod_user_id: d.user.id, email: d.user.email,
      ...Object.fromEntries(Object.entries(angaben).filter(([k]) => !["aktiv", "einverstanden"].includes(k))),
      ...(site?.slug ? { profil_url: `${SITE}/d/${encodeURIComponent(site.slug)}` } : {}),
      ...(det?.avatar_url ? { profilbild: det.avatar_url } : {}),
    });
    await d.s.auth.updateUser({ data: { agentur: { ...angaben, seit: new Date().toISOString() } } });
    return NextResponse.json({ ok: true, ergebnis: r });
  } catch (e) {
    return fehler(502, e instanceof Error ? e.message : "Agentur nicht erreichbar.");
  }
}

export async function DELETE() {
  const d = await dom(); if ("error" in d) return d.error;
  const meta = (d.user.user_metadata?.agentur ?? {}) as Record<string, unknown>;
  try { await agentur("DELETE", { hod_user_id: d.user.id, email: d.user.email }); }
  catch (e) { return fehler(502, e instanceof Error ? e.message : "Agentur nicht erreichbar."); }
  await d.s.auth.updateUser({ data: { agentur: { ...meta, aktiv: false } } });
  return NextResponse.json({ ok: true });
}
