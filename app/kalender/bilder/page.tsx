"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { BookableWindow, BookingProfile, durationLabel, eur, normalizePrices } from "../../../lib/booking/pricing";
import { CreatorExtras, LONGTERM_PACKAGES, normalizeExtras, PREP_PACKAGES, prepMessagesLabel } from "../../../lib/booking/extras";
import { downloadCanvas, drawCalendarImage, drawStatusCard, ImageWindow, StatusCard } from "../../../lib/booking/images";
import "../booking/booking.css";

type Mode = "all" | "month" | "day";

export default function ImagesPage() {
  const [uid, setUid] = useState("");
  const [name, setName] = useState("Member of the House");
  const [footer, setFooter] = useState("Buchung über House of Doms");
  const [windows, setWindows] = useState<ImageWindow[]>([]);
  const [vacations, setVacations] = useState<{ starts_on: string; ends_on: string }[]>([]);
  const [cams, setCams] = useState<{ cam_date: string; starts_at: string; ends_at: string; note: string | null }[]>([]);
  const [profile, setProfile] = useState<BookingProfile | null>(null);
  const [extras, setExtras] = useState<CreatorExtras | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [mode, setMode] = useState<Mode>("all");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [showDuo, setShowDuo] = useState<boolean | null>(null);
  const [preview, setPreview] = useState("");
  const [custom, setCustom] = useState({ eyebrow: "Neuigkeiten", title: "", intro: "" });

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        window.location.href = "/anmelden?next=/kalender/bilder";
        return;
      }
      const id = auth.user.id;
      setUid(id);
      const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
      const [win, prof, ex, vac, cam, site] = await Promise.all([
        supabase.rpc("get_bookable_windows", { p_creator_id: id }),
        supabase.rpc("get_creator_booking_profile", { p_creator_id: id }),
        supabase.rpc("get_creator_extras", { p_creator_id: id }),
        supabase.from("domina_vacations").select("starts_on,ends_on").eq("creator_id", id).gte("ends_on", today).order("starts_on"),
        supabase.from("calendar_cam_times").select("cam_date,starts_at,ends_at,note").eq("creator_id", id).gte("cam_date", today).order("cam_date").order("starts_at"),
        supabase.from("domina_sites").select("slug,display_name").eq("owner_id", id).maybeSingle(),
      ]);
      if (win.error) setMsg(win.error.message);
      const list = ((win.data || []) as BookableWindow[]).filter((w) => w.creator_id === id);
      // Duo-Namen auch dann, wenn sie im öffentlichen Kalender versteckt sind (Bild fragt extra nach).
      const { data: days } = list.length ? await supabase.from("studio_days").select("id,duo_partner").in("id", list.map((w) => w.id)) : { data: [] };
      const names = new Map(((days || []) as { id: string; duo_partner: string | null }[]).map((d) => [d.id, d.duo_partner]));
      const busy = await Promise.all(list.map((w) => supabase.rpc("get_window_busy", { p_window_id: w.id }).then((r) => (r.data || []) as ImageWindow["busy"])));
      setWindows(list.map((w, i) => ({ ...w, duo_partner: names.get(w.id) ?? w.duo_partner, busy: busy[i] })));
      const p = ((prof.data || [])[0] as BookingProfile | undefined) ?? null;
      if (p) {
        setProfile({ ...p, session_prices: normalizePrices(p.session_prices) });
        setName(p.display_name);
      }
      if (site.data?.display_name) setName(site.data.display_name);
      if (site.data?.slug) setFooter(`Buchen: ${window.location.host}/buchen/${site.data.slug}`);
      setExtras(normalizeExtras((ex.data || [])[0]));
      setVacations((vac.data || []) as typeof vacations);
      setCams((cam.data || []) as typeof cams);
      setLoading(false);
    })();
  }, []);

  const months = useMemo(() => [...new Set(windows.map((w) => w.event_date.slice(0, 7)))].sort(), [windows]);
  const days = useMemo(() => [...new Set(windows.map((w) => w.event_date))].sort(), [windows]);
  const selected = windows.filter((w) => (mode === "month" ? w.event_date.startsWith(month) : mode === "day" ? w.event_date === day : true));
  const hasDuoNames = selected.some((w) => w.session_mode !== "single" && w.duo_partner);

  const cards = useMemo<StatusCard[]>(() => {
    const out: StatusCard[] = [];
    if (profile) {
      out.push({
        key: "preise",
        eyebrow: "Studio · Preise",
        title: "Meine Preise",
        rows: [
          ...profile.session_prices.map((p) => ({ label: durationLabel(p.minutes), value: eur(p.price_cents) })),
          { label: "Duo-Session", value: eur(profile.duo_hourly_price_cents), note: "je angefangener Stunde & Person" },
          ...(profile.rest_time_enabled ? [{ label: "Liegezeit", value: `ab ${eur(profile.rest_time_unsupervised_cents)}`, note: "pro Stunde" }] : []),
        ],
        note: "Anfragen über meinen Kalender",
      });
    }
    const free = windows.filter((w) => !w.fully_booked).slice(0, 7);
    out.push({
      key: "kalender",
      eyebrow: "Kalender",
      title: "Freie Termine",
      rows: free.map((w) => ({
        label: new Date(`${w.event_date}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }),
        value: `${w.starts_at.slice(0, 5)}–${w.ends_at.slice(0, 5)}`,
        note: [w.studio_name, w.session_mode === "duo" ? "Duo" : w.session_mode === "flex" ? "Flex" : "", w.is_content_shoot ? "Content" : ""].filter(Boolean).join(" · "),
      })),
      intro: free.length ? undefined : "Gerade ist alles belegt. Trag dich in die Warteliste ein.",
    });
    if (cams.length)
      out.push({ key: "cam", eyebrow: "Online", title: "Cam-Sessions", rows: cams.slice(0, 7).map((c) => ({ label: new Date(`${c.cam_date}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }), value: `${c.starts_at.slice(0, 5)}–${c.ends_at.slice(0, 5)}`, note: c.note ?? undefined })) });
    if (windows.some((w) => w.session_mode !== "single"))
      out.push({ key: "duo", eyebrow: "Zu zweit", title: "Duo-Sessions", intro: "Zwei Members of the House, doppelte Aufmerksamkeit.", rows: windows.filter((w) => w.session_mode !== "single").slice(0, 6).map((w) => ({ label: new Date(`${w.event_date}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }), value: `${w.starts_at.slice(0, 5)}–${w.ends_at.slice(0, 5)}`, note: showDuo && w.duo_partner ? `mit ${w.duo_partner}` : undefined })) });
    if (extras?.prep_enabled)
      out.push({ key: "vorbereitung", eyebrow: "Zusatz-Paket", title: "Vorbereitung", intro: "Bis zu deiner Session bekommst du Bilder und Sprachnachrichten zur Einstimmung.", rows: PREP_PACKAGES.filter((p) => Number(extras.prep_prices[p.key] ?? 0) > 0).map((p) => ({ label: p.key, value: `${eur(Number(extras.prep_prices[p.key]))}/Woche`, note: prepMessagesLabel(p.perWeek) })) });
    if (extras?.longterm_enabled)
      out.push({ key: "langzeiterziehung", eyebrow: "Über Wochen und Monate", title: "Langzeiterziehung", rows: LONGTERM_PACKAGES.filter((p) => Number(extras.longterm_prices[p.key] ?? 0) > 0).map((p) => ({ label: p.key, value: `${eur(Number(extras.longterm_prices[p.key]))}/Monat`, note: `${p.perWeek} Aufgabe${p.perWeek === 1 ? "" : "n"} pro Woche` })), closing: "Bezahlt wird im Voraus." });
    if (custom.title.trim()) out.push({ key: "eigenes", eyebrow: custom.eyebrow || "Neuigkeiten", title: custom.title, intro: custom.intro || undefined });
    return out;
  }, [profile, windows, cams, extras, custom, showDuo]);

  function calendarCanvas(withDuo: boolean) {
    return drawCalendarImage({ name, windows: selected, vacations: mode === "all" ? vacations : [], showDuoName: withDuo, footer });
  }
  function previewCalendar() {
    setPreview(calendarCanvas(Boolean(showDuo)).toDataURL("image/png"));
  }
  async function saveCalendar() {
    // Wie bei Lady Vanillaice: vor dem Bild fragen, ob der Duo-Name drauf soll.
    let withDuo = Boolean(showDuo);
    if (hasDuoNames && showDuo === null) {
      withDuo = confirm("Soll der Name der Duo-Kollegin mit aufs Bild?");
      setShowDuo(withDuo);
    }
    const suffix = mode === "month" ? month : mode === "day" ? day : "alle";
    await downloadCanvas(calendarCanvas(withDuo), `kalender-${suffix}.png`);
  }

  return (
    <main style={{ minHeight: "100vh", background: "#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <div className="bk-admin" style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        <header>
          <Link href="/kalender" style={{ color: "#d6b56a", textDecoration: "none" }}>← Kalender</Link>
          <span className="bk-eyebrow" style={{ marginTop: 18 }}>MEMBER OF THE HOUSE · BILDER ZUM TEILEN</span>
          <h1 style={{ font: "42px Georgia,serif", margin: "8px 0" }}>Kalender- &amp; Statusbilder</h1>
          <p style={{ color: "#aaa1ae", margin: 0 }}>Bilder für WhatsApp-Status, Instagram oder Telegram, direkt aus deinem Kalender und deinen Preisen. Auf dem Handy öffnet sich gleich „Teilen“.</p>
        </header>
        {msg && <p className="bk-card">{msg}</p>}
        {loading ? <p className="bk-card">Wird geladen …</p> : (
          <>
            <section className="bk-card" style={{ display: "grid", gap: 12 }}>
              <span className="bk-eyebrow">KALENDERBILD</span>
              <div className="bk-cust-chips">
                <button type="button" className={`bk-chip ${mode === "all" ? "active" : ""}`} onClick={() => setMode("all")}>Alle freien Termine</button>
                <button type="button" className={`bk-chip ${mode === "month" ? "active" : ""}`} onClick={() => { setMode("month"); setMonth(month || months[0] || ""); }}>Monat</button>
                <button type="button" className={`bk-chip ${mode === "day" ? "active" : ""}`} onClick={() => { setMode("day"); setDay(day || days[0] || ""); }}>Einzelner Tag</button>
                {mode === "month" && <select value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{new Date(`${m}-01T12:00:00`).toLocaleDateString("de-DE", { month: "long", year: "numeric" })}</option>)}</select>}
                {mode === "day" && <select value={day} onChange={(e) => setDay(e.target.value)}>{days.map((d) => <option key={d} value={d}>{new Date(`${d}T12:00:00`).toLocaleDateString("de-DE")}</option>)}</select>}
              </div>
              {hasDuoNames && (
                <label className="bk-check"><input type="checkbox" checked={Boolean(showDuo)} onChange={(e) => setShowDuo(e.target.checked)} /><span>Name der Duo-Kollegin aufs Bild</span></label>
              )}
              <label style={{ display: "grid", gap: 5, fontSize: 12, color: "#aaa1ae" }}>Fußzeile<input value={footer} onChange={(e) => setFooter(e.target.value)} maxLength={80} style={{ padding: 10, background: "#141118", border: "1px solid #30283a", color: "#f7f2f8", borderRadius: 10 }} /></label>
              <p className="bk-hint" style={{ margin: 0 }}>{selected.length} Zeitfenster · Flex, Duo, Content und Extra-Zeit stehen auf jeder Karte, Urlaub unten.</p>
              <div className="bk-row-actions">
                <button type="button" className="bk-chip" onClick={previewCalendar}>Vorschau</button>
                <button type="button" className="bk-primary" onClick={() => void saveCalendar()}>Bild speichern / teilen</button>
              </div>
              {preview && <img src={preview} alt="Vorschau Kalenderbild" style={{ width: "100%", maxWidth: 420, borderRadius: 12, border: "1px solid #30283a" }} />}
            </section>

            <section className="bk-card" style={{ display: "grid", gap: 12 }}>
              <span className="bk-eyebrow">STATUSBILDER (1080 × 1920)</span>
              <div className="bk-pkg-grid">
                {cards.map((c) => <StatusPreview key={c.key} card={c} name={name} footer={footer} uid={uid} />)}
              </div>
              <details className="bk-details">
                <summary>+ Eigenes Statusbild</summary>
                <div className="bk-cust-form" style={{ marginTop: 8 }}>
                  <label>Überschrift klein<input value={custom.eyebrow} onChange={(e) => setCustom({ ...custom, eyebrow: e.target.value })} maxLength={40} /></label>
                  <label>Titel<input value={custom.title} onChange={(e) => setCustom({ ...custom, title: e.target.value })} maxLength={60} /></label>
                  <label>Text<textarea rows={4} value={custom.intro} onChange={(e) => setCustom({ ...custom, intro: e.target.value })} maxLength={500} /></label>
                </div>
              </details>
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function StatusPreview({ card, name, footer }: { card: StatusCard; name: string; footer: string; uid: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    setSrc(drawStatusCard(card, name, footer).toDataURL("image/png"));
  }, [card, name, footer]);
  return (
    <div className="bk-pkg">
      <span>{card.title}</span>
      {src && <img src={src} alt={card.title} style={{ width: "100%", borderRadius: 10 }} />}
      <button type="button" className="bk-primary" onClick={() => void downloadCanvas(drawStatusCard(card, name, footer), `status-${card.key}.png`)}>Speichern / teilen</button>
    </div>
  );
}
