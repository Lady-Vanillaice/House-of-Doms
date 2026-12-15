"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import {
  berlinDateKey,
  BookingSettings,
  CalendarSpecial,
  DEFAULT_PROFILE,
  DepositMode,
  eur,
  formatDateLong,
  formatSpecialCondition,
  hm,
  normalizePrices,
  PriceEntry,
} from "../../../lib/booking/pricing";
import "../booking/booking.css";
import { CreatorExtras, LONGTERM_PACKAGES, normalizeExtras, PREP_MIN_DAYS, PREP_PACKAGES, prepMessagesLabel } from "../../../lib/booking/extras";

type WaitlistEntry = { id: string; waitlist_date: string; name: string; email: string; available_from: string; available_to: string; status: "waiting" | "contacted"; created_at: string };

const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",").replace(",00", "");
const toCents = (value: string) => Math.round(Number(String(value).replace(",", ".") || 0) * 100);
const DURATION_OPTIONS = [30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480];

export default function BookingSettingsPage() {
  const [uid, setUid] = useState("");
  const [siteSlug, setSiteSlug] = useState<string | null>(null);
  const [settings, setSettings] = useState<BookingSettings | null>(null);
  const [prices, setPrices] = useState<Array<{ minutes: string; price: string }>>([]);
  const [hourly, setHourly] = useState("");
  const [duoHourly, setDuoHourly] = useState("");
  const [restUnsup, setRestUnsup] = useState("");
  const [restSup, setRestSup] = useState("");
  const [depositFixed, setDepositFixed] = useState("");
  const [specials, setSpecials] = useState<CalendarSpecial[]>([]);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = "/anmelden?next=/kalender/einstellungen";
      return;
    }
    setUid(auth.user.id);
    const { data: site } = await supabase.from("domina_sites").select("slug,is_published").eq("owner_id", auth.user.id).maybeSingle();
    setSiteSlug(site?.is_published ? site.slug : null);
    const { data, error } = await supabase.rpc("get_my_booking_settings");
    if (error) {
      setMsg(error.message);
      setLoading(false);
      return;
    }
    const s = { ...DEFAULT_PROFILE, ...(data as BookingSettings) } as BookingSettings;
    s.session_prices = normalizePrices(s.session_prices);
    setSettings(s);
    setPrices(s.session_prices.map((p) => ({ minutes: String(p.minutes), price: euroInput(p.price_cents) })));
    setHourly(euroInput(s.hourly_price_cents));
    setDuoHourly(euroInput(s.duo_hourly_price_cents));
    setRestUnsup(euroInput(s.rest_time_unsupervised_cents));
    setRestSup(euroInput(s.rest_time_supervised_cents));
    setDepositFixed(s.deposit_mode === "fixed" ? euroInput(s.deposit_value) : "50");
    let { data: sp, error: spErr } = await supabase.rpc("get_calendar_specials", { p_creator_ids: [auth.user.id] });
    if (spErr) {
      ({ data: sp } = await supabase.from("calendar_specials").select("id,creator_id,special_date,title,description,outfit,min_hours").eq("creator_id", auth.user.id).gte("special_date", berlinDateKey(new Date())).order("special_date"));
    }
    setSpecials((sp || []) as CalendarSpecial[]);
    const { data: wl } = await supabase
      .from("calendar_waitlist")
      .select("id,waitlist_date,name,email,available_from,available_to,status,created_at")
      .eq("creator_id", auth.user.id)
      .gte("waitlist_date", berlinDateKey(new Date()))
      .order("waitlist_date");
    setWaitlist((wl || []) as WaitlistEntry[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function patch(p: Partial<BookingSettings>) {
    setSettings((s) => (s ? { ...s, ...p } : s));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    const sessionPrices: PriceEntry[] = prices
      .filter((p) => p.minutes.trim() && p.price.trim())
      .map((p) => ({ minutes: Number(p.minutes), price_cents: toCents(p.price) }));
    if (sessionPrices.some((p) => !Number.isFinite(p.minutes) || p.minutes < 15 || p.price_cents < 0)) {
      setMsg("Bitte bei jedem Preis eine Dauer ab 15 Minuten und einen Betrag angeben.");
      return;
    }
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("save_my_booking_settings", {
      p: {
        session_prices: sessionPrices,
        hourly_price_cents: toCents(hourly),
        duo_hourly_price_cents: toCents(duoHourly),
        offered_durations: settings.offered_durations,
        rest_time_enabled: settings.rest_time_enabled,
        rest_time_unsupervised_cents: toCents(restUnsup),
        rest_time_supervised_cents: toCents(restSup),
        deposit_mode: settings.deposit_mode,
        deposit_value: settings.deposit_mode === "fixed" ? toCents(depositFixed) : settings.deposit_mode === "percent" ? settings.deposit_value : 0,
        deposit_instructions: settings.deposit_instructions,
        reservation_hold_hours: settings.reservation_hold_hours,
        waitlist_enabled: settings.waitlist_enabled,
        booking_audience: settings.booking_audience,
      },
    });
    setSaving(false);
    if (error) {
      setMsg(error.message);
      return;
    }
    setMsg("Einstellungen gespeichert.");
    await load();
  }

  return (
    <main style={{ minHeight: "100vh", background: "#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <header style={{ maxWidth: 1100, margin: "0 auto 20px" }}>
        <Link href="/kalender" style={{ color: "#d6b56a", textDecoration: "none" }}>← Kalender</Link>
        <span className="bk-eyebrow" style={{ marginTop: 18 }}>MEMBER OF THE HOUSE · BUCHUNG</span>
        <h1 style={{ font: "42px Georgia,serif", margin: "8px 0" }}>Preise &amp; Buchungseinstellungen</h1>
        <p style={{ color: "#aaa1ae", margin: 0 }}>
          Diese Angaben gelten nur für deine Termine. <Link href="/kalender/buchungen" style={{ color: "#d6b56a" }}>Zu den Buchungen</Link>
        </p>
      </header>
      {msg && <p className="bk-card" style={{ maxWidth: 1100, margin: "0 auto 14px" }}>{msg}</p>}
      {loading || !settings ? (
        <section className="bk-card" style={{ maxWidth: 1100, margin: "0 auto" }}>Wird geladen …</section>
      ) : (
        <div className="bk-admin" style={{ maxWidth: 1100, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
          <form className="bk-card" onSubmit={save} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <section>
              <span className="bk-eyebrow">SESSION-PREISE (SINGLE)</span>
              <p className="bk-hint">Festpreise pro Dauer. Für alle anderen Dauern gilt der Stundenpreis anteilig.</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                {prices.map((p, i) => (
                  <div key={i} className="bk-grid" style={{ alignItems: "end" }}>
                    <label>Dauer (Minuten)<input inputMode="numeric" value={p.minutes} onChange={(e) => setPrices(prices.map((x, j) => (j === i ? { ...x, minutes: e.target.value } : x)))} /></label>
                    <label>Preis in €<input inputMode="decimal" value={p.price} onChange={(e) => setPrices(prices.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} /></label>
                    <button type="button" className="bk-status" style={{ cursor: "pointer", height: 40 }} onClick={() => setPrices(prices.filter((_, j) => j !== i))}>Entfernen</button>
                  </div>
                ))}
                <button type="button" className="bk-status" style={{ cursor: "pointer", alignSelf: "flex-start" }} onClick={() => setPrices([...prices, { minutes: "", price: "" }])}>+ Preis hinzufügen</button>
              </div>
              <div className="bk-grid" style={{ marginTop: 12 }}>
                <label>Stundenpreis für andere Dauern (€)<input inputMode="decimal" value={hourly} onChange={(e) => setHourly(e.target.value)} /></label>
                <label>Duo: € je angefangener Stunde &amp; Person<input inputMode="decimal" value={duoHourly} onChange={(e) => setDuoHourly(e.target.value)} /></label>
              </div>
            </section>

            <section>
              <span className="bk-eyebrow">BUCHBARE DAUERN</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 10 }}>
                {DURATION_OPTIONS.map((m) => (
                  <label key={m} className="bk-check" style={{ alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={settings.offered_durations.includes(m)}
                      onChange={(e) =>
                        patch({ offered_durations: e.target.checked ? [...settings.offered_durations, m].sort((a, b) => a - b) : settings.offered_durations.filter((x) => x !== m) })
                      }
                    />
                    <span>{m} Min.</span>
                  </label>
                ))}
              </div>
              <p className="bk-hint">„Ganztags“ und „Individuell“ sind immer zusätzlich wählbar.</p>
            </section>

            <section>
              <span className="bk-eyebrow">LIEGEZEIT</span>
              <label className="bk-check" style={{ marginTop: 10 }}>
                <input type="checkbox" checked={settings.rest_time_enabled} onChange={(e) => patch({ rest_time_enabled: e.target.checked })} />
                <span>Gäste können Liegezeit dazubuchen</span>
              </label>
              {settings.rest_time_enabled && (
                <div className="bk-grid" style={{ marginTop: 10 }}>
                  <label>Unbeaufsichtigt (€ pro Stunde)<input inputMode="decimal" value={restUnsup} onChange={(e) => setRestUnsup(e.target.value)} /></label>
                  <label>Beaufsichtigt (€ pro Stunde)<input inputMode="decimal" value={restSup} onChange={(e) => setRestSup(e.target.value)} /></label>
                </div>
              )}
            </section>

            <section>
              <span className="bk-eyebrow">ANZAHLUNG &amp; RESTZAHLUNG</span>
              <div className="bk-grid" style={{ marginTop: 10 }}>
                <label>
                  Anzahlung
                  <select value={settings.deposit_mode} onChange={(e) => patch({ deposit_mode: e.target.value as DepositMode, deposit_value: e.target.value === "percent" ? settings.deposit_value || 30 : settings.deposit_value })}>
                    <option value="manual">Betrag lege ich bei jeder Bestätigung fest</option>
                    <option value="fixed">Fester Betrag</option>
                    <option value="percent">Prozent vom Gesamtpreis</option>
                    <option value="none">Keine Anzahlung</option>
                  </select>
                </label>
                {settings.deposit_mode === "fixed" && <label>Betrag in €<input inputMode="decimal" value={depositFixed} onChange={(e) => setDepositFixed(e.target.value)} /></label>}
                {settings.deposit_mode === "percent" && (
                  <label>Prozent<input type="number" min={1} max={100} value={settings.deposit_value} onChange={(e) => patch({ deposit_value: Number(e.target.value) || 0 })} /></label>
                )}
                <label>
                  Reservierung hält (Stunden)
                  <input type="number" min={1} max={336} value={settings.reservation_hold_hours} onChange={(e) => patch({ reservation_hold_hours: Number(e.target.value) || 24 })} />
                </label>
              </div>
              <label style={{ marginTop: 10 }}>
                Zahlungshinweise für die Anzahlung (sehen nur Gäste mit offener Anzahlung)
                <textarea rows={3} value={settings.deposit_instructions} onChange={(e) => patch({ deposit_instructions: e.target.value })} placeholder="z. B. PayPal an …, oder Überweisung an IBAN … mit Verwendungszweck Datum + Name" />
              </label>
              <p className="bk-hint">Die Restzahlung erfolgt vor Ort und wird in der Buchung eingetragen. Eine Online-Zahlung kann später angebunden werden.</p>
            </section>

            <section>
              <span className="bk-eyebrow">WER DARF BUCHEN</span>
              <div className="bk-grid" style={{ marginTop: 10 }}>
                <label>
                  Sichtbarkeit deiner freigegebenen Zeitfenster
                  <select value={settings.booking_audience} onChange={(e) => patch({ booking_audience: e.target.value as "all" | "members" })}>
                    <option value="all">Alle (über deine Buchungsseite, Anfrage mit Anmeldung)</option>
                    <option value="members">Nur Mitglieder meines Houses</option>
                  </select>
                </label>
              </div>
              <label className="bk-check" style={{ marginTop: 10 }}>
                <input type="checkbox" checked={settings.waitlist_enabled} onChange={(e) => patch({ waitlist_enabled: e.target.checked })} />
                <span>Warteliste für ausgebuchte Tage anbieten</span>
              </label>
              <p className="bk-hint">
                {siteSlug ? (
                  <>Deine Buchungsseite: <a href={`/buchen/${siteSlug}`} style={{ color: "#d6b56a" }}>/buchen/{siteSlug}</a> (verlinkt auf deiner Homepage)</>
                ) : (
                  <>Sobald deine <Link href="/homepage-builder" style={{ color: "#d6b56a" }}>Homepage</Link> veröffentlicht ist, bekommst du eine eigene Buchungsseite.</>
                )}
              </p>
            </section>

            <button className="bk-primary" disabled={saving} style={{ alignSelf: "flex-start" }}>{saving ? "Speichert …" : "Einstellungen speichern"}</button>
          </form>

          <Specials uid={uid} specials={specials} reload={load} setMsg={setMsg} />
          <Vacations uid={uid} setMsg={setMsg} />
          <CamTimes uid={uid} setMsg={setMsg} />
          <ExtrasSettings uid={uid} setMsg={setMsg} />
          <Waitlist entries={waitlist} reload={load} setMsg={setMsg} />
          <p className="bk-hint">Beispielrechnung mit deinen Preisen: 60 Min. Single = {eur(normalizePrices(settings.session_prices).find((p) => p.minutes === 60)?.price_cents ?? settings.hourly_price_cents)}, 60 Min. Duo = {eur(settings.duo_hourly_price_cents * 2)}.</p>
        </div>
      )}
    </main>
  );
}

function Specials({ uid, specials, reload, setMsg }: { uid: string; specials: CalendarSpecial[]; reload: () => Promise<void>; setMsg: (m: string) => void }) {
  const [date, setDate] = useState(berlinDateKey(new Date()));
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [outfit, setOutfit] = useState("");
  const [minHours, setMinHours] = useState("");
  const [maxCount, setMaxCount] = useState("");

  async function add(event: FormEvent) {
    event.preventDefault();
    const parsed = minHours.trim() ? Number(minHours.replace(",", ".")) : null;
    if (parsed != null && (!Number.isFinite(parsed) || parsed < 0.5 || parsed > 24)) {
      setMsg("Mindestdauer bitte zwischen 0,5 und 24 Stunden angeben.");
      return;
    }
    const count = maxCount.trim() ? Number(maxCount) : null;
    if (count != null && (!Number.isInteger(count) || count < 1 || count > 99)) {
      setMsg("Anzahl bitte als ganze Zahl zwischen 1 und 99 angeben.");
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.from("calendar_specials").upsert(
      { creator_id: uid, special_date: date, title: title.trim(), description: description.trim(), outfit: outfit.trim() || null, min_hours: parsed, ...(count != null ? { max_count: count } : {}) },
      { onConflict: "creator_id,special_date" },
    );
    if (error) {
      setMsg(error.message);
      return;
    }
    setTitle("");
    setDescription("");
    setOutfit("");
    setMinHours("");
    setMaxCount("");
    setMsg("Special gespeichert.");
    await reload();
  }

  async function remove(id: string) {
    const supabase = createClient();
    const { error } = await supabase.from("calendar_specials").delete().eq("id", id);
    if (error) setMsg(error.message);
    else await reload();
  }

  return (
    <section className="bk-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span className="bk-eyebrow">SPECIALS</span>
      <p className="bk-hint" style={{ margin: 0 }}>Thementage im Kalender, optional mit Mindestdauer und Outfit. Ein Special pro Tag.</p>
      {specials.map((s) => (
        <div key={s.id} className="bk-special">
          <span className="bk-eyebrow">{formatDateLong(s.special_date)}</span>
          <strong>{s.title}</strong>
          {s.min_hours != null && <em>{formatSpecialCondition(Number(s.min_hours))}</em>}
          {s.outfit && <small>Outfit: {s.outfit}</small>}
          {s.max_count != null && <small>Gebucht: {s.booked_count ?? 0} von {s.max_count}{s.sold_out ? " · ausgebucht, im Kalender ausgeblendet" : ""}</small>}
          <p>{s.description}</p>
          <button type="button" className="bk-status" style={{ cursor: "pointer", alignSelf: "flex-start" }} onClick={() => void remove(s.id)}>Löschen</button>
        </div>
      ))}
      <form onSubmit={add} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="bk-grid">
          <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label>Titel<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required /></label>
          <label>Mindestdauer in Stunden (optional)<input value={minHours} onChange={(e) => setMinHours(e.target.value)} placeholder="z. B. 2 oder 1,5" /></label>
          <label>Outfit (optional)<input value={outfit} onChange={(e) => setOutfit(e.target.value)} maxLength={200} /></label>
          <label>Anzahl (optional)<input inputMode="numeric" value={maxCount} onChange={(e) => setMaxCount(e.target.value)} placeholder="z. B. 2" /><small className="bk-hint">{maxCount.trim() ? `Nach ${maxCount} Buchung(en) an diesem Tag verschwindet das Special. Stornos geben wieder frei.` : "Leer lassen, wenn es beliebig viele gibt."}</small></label>
        </div>
        <label>Beschreibung<textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1200} required /></label>
        <button className="bk-primary" style={{ alignSelf: "flex-start" }}>Special speichern</button>
      </form>
    </section>
  );
}

function Waitlist({ entries, reload, setMsg }: { entries: WaitlistEntry[]; reload: () => Promise<void>; setMsg: (m: string) => void }) {
  async function setStatus(id: string, status: "waiting" | "contacted") {
    const supabase = createClient();
    const { error } = await supabase.from("calendar_waitlist").update({ status }).eq("id", id);
    if (error) setMsg(error.message);
    else await reload();
  }
  async function remove(id: string) {
    const supabase = createClient();
    const { error } = await supabase.from("calendar_waitlist").delete().eq("id", id);
    if (error) setMsg(error.message);
    else await reload();
  }
  return (
    <section id="warteliste" className="bk-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <span className="bk-eyebrow">WARTELISTE</span>
      {entries.length === 0 && <p className="bk-empty">Niemand auf der Warteliste.</p>}
      {entries.map((w) => (
        <article key={w.id} className="bk-slot">
          <div>
            <strong>{formatDateLong(w.waitlist_date)}</strong>
            <span>{w.name} · <a href={`mailto:${w.email}`} style={{ color: "#d6b56a" }}>{w.email}</a></span>
            <small>Verfügbar {hm(w.available_from)}–{hm(w.available_to)} Uhr · {w.status === "contacted" ? "kontaktiert" : "wartet"}</small>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <button type="button" onClick={() => void setStatus(w.id, w.status === "contacted" ? "waiting" : "contacted")}>
              {w.status === "contacted" ? "Wieder wartend" : "Kontaktiert"}
            </button>
            <button type="button" style={{ background: "transparent", color: "#f08a9b", border: "1px solid #f08a9b" }} onClick={() => void remove(w.id)}>Entfernen</button>
          </div>
        </article>
      ))}
    </section>
  );
}

function Vacations({ uid, setMsg }: { uid: string; setMsg: (m: string) => void }) {
  const [rows, setRows] = useState<Array<{ id: string; starts_on: string; ends_on: string }>>([]);
  const [from, setFrom] = useState(berlinDateKey(new Date()));
  const [to, setTo] = useState(berlinDateKey(new Date()));
  const load = useCallback(async () => {
    if (!uid) return;
    const { data } = await createClient().from("domina_vacations").select("id,starts_on,ends_on").eq("creator_id", uid).gte("ends_on", berlinDateKey(new Date())).order("starts_on");
    setRows((data || []) as Array<{ id: string; starts_on: string; ends_on: string }>);
  }, [uid]);
  useEffect(() => {
    void load();
  }, [load]);
  async function add(event: FormEvent) {
    event.preventDefault();
    if (to < from) {
      setMsg("Das Ende des Urlaubs muss nach dem Anfang liegen.");
      return;
    }
    const { error } = await createClient().from("domina_vacations").insert({ creator_id: uid, starts_on: from, ends_on: to });
    if (error) setMsg(error.message);
    else {
      setMsg("Urlaub eingetragen. Die Tage sind im Kalender orange markiert und nicht buchbar.");
      await load();
    }
  }
  async function remove(id: string) {
    const { error } = await createClient().from("domina_vacations").delete().eq("id", id);
    if (error) setMsg(error.message);
    else await load();
  }
  return (
    <section className="bk-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span className="bk-eyebrow">URLAUB</span>
      <p className="bk-hint" style={{ margin: 0 }}>An Urlaubstagen zeigt der Kalender „Urlaub“ in Orange, und niemand kann buchen.</p>
      {rows.map((r) => (
        <div key={r.id} className="bk-vacation" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span>{formatDateLong(r.starts_on)}{r.ends_on !== r.starts_on ? ` bis ${formatDateLong(r.ends_on)}` : ""}</span>
          <button type="button" className="bk-status" style={{ cursor: "pointer" }} onClick={() => void remove(r.id)}>Löschen</button>
        </div>
      ))}
      <form onSubmit={add} className="bk-grid" style={{ alignItems: "end" }}>
        <label>Von<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} required /></label>
        <label>Bis<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required /></label>
        <button className="bk-primary">Urlaub eintragen</button>
      </form>
    </section>
  );
}

function CamTimes({ uid, setMsg }: { uid: string; setMsg: (m: string) => void }) {
  const [rows, setRows] = useState<Array<{ id: string; cam_date: string; starts_at: string; ends_at: string; note: string | null }>>([]);
  const [date, setDate] = useState(berlinDateKey(new Date()));
  const [from, setFrom] = useState("20:00");
  const [to, setTo] = useState("22:00");
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    if (!uid) return;
    const { data } = await createClient().from("calendar_cam_times").select("id,cam_date,starts_at,ends_at,note").eq("creator_id", uid).gte("cam_date", berlinDateKey(new Date())).order("cam_date").order("starts_at");
    setRows((data || []) as typeof rows);
  }, [uid]);
  useEffect(() => {
    void load();
  }, [load]);
  async function add(event: FormEvent) {
    event.preventDefault();
    if (to <= from) {
      setMsg("Die Endzeit muss nach der Startzeit liegen.");
      return;
    }
    const { error } = await createClient().from("calendar_cam_times").insert({ creator_id: uid, cam_date: date, starts_at: from, ends_at: to, note: note.trim() || null });
    if (error) setMsg(error.message);
    else {
      setNote("");
      setMsg("Cam-Zeit gespeichert. Sie erscheint lila im Kalender.");
      await load();
    }
  }
  async function remove(id: string) {
    const { error } = await createClient().from("calendar_cam_times").delete().eq("id", id);
    if (error) setMsg(error.message);
    else await load();
  }
  return (
    <section className="bk-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span className="bk-eyebrow">CAM-ZEITEN</span>
      <p className="bk-hint" style={{ margin: 0 }}>Zeiten für Cam-Sessions. Sie stehen lila im Kalender, mit deinem Hinweis.</p>
      {rows.map((r) => (
        <div key={r.id} className="bk-cam" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <span>{formatDateLong(r.cam_date)} · {r.starts_at.slice(0, 5)}–{r.ends_at.slice(0, 5)} Uhr{r.note ? ` · ${r.note}` : ""}</span>
          <button type="button" className="bk-status" style={{ cursor: "pointer" }} onClick={() => void remove(r.id)}>Löschen</button>
        </div>
      ))}
      <form onSubmit={add} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="bk-grid">
          <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label>Von<input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required /></label>
          <label>Bis<input type="time" value={to} onChange={(e) => setTo(e.target.value)} required /></label>
          <label>Hinweis (optional)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></label>
        </div>
        <button className="bk-primary" style={{ alignSelf: "flex-start" }}>Cam-Zeit speichern</button>
      </form>
    </section>
  );
}

/** Zusatz-Pakete: Vorbereitung und Langzeiterziehung an/aus, Preise pro Domina. */
function ExtrasSettings({ uid, setMsg }: { uid: string; setMsg: (m: string) => void }) {
  const [ex, setEx] = useState<CreatorExtras | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!uid) return;
    void createClient().rpc("get_creator_extras", { p_creator_id: uid }).then(({ data }) => setEx(normalizeExtras((data || [])[0])));
  }, [uid]);
  if (!ex) return null;
  const euro = (c: number | undefined) => String(Math.round(Number(c ?? 0) / 100));
  const cents = (v: string) => Math.max(0, Math.round(Number(v.replace(",", ".")) * 100) || 0);
  async function save() {
    if (!ex) return;
    setSaving(true);
    const { error } = await createClient().from("domina_extras_settings").upsert({ creator_id: uid, ...ex, updated_at: new Date().toISOString() });
    setSaving(false);
    setMsg(error ? error.message : "Zusatz-Pakete gespeichert.");
  }
  return (
    <section className="bk-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span className="bk-eyebrow">ZUSATZ-PAKETE</span>
      <label className="bk-check"><input type="checkbox" checked={ex.prep_enabled} onChange={(e) => setEx({ ...ex, prep_enabled: e.target.checked })} /><span>Vorbereitung anbieten: Bilder/Sprachnachrichten bis zur Session (ab {PREP_MIN_DAYS} Tagen vor dem Termin buchbar)</span></label>
      {ex.prep_enabled && (
        <div className="bk-grid">
          {PREP_PACKAGES.map((p) => (
            <label key={p.key}>{p.key} · {prepMessagesLabel(p.perWeek)} · € pro Woche
              <input inputMode="decimal" value={euro(ex.prep_prices[p.key])} onChange={(e) => setEx({ ...ex, prep_prices: { ...ex.prep_prices, [p.key]: cents(e.target.value) } })} />
            </label>
          ))}
        </div>
      )}
      {ex.prep_enabled && <p className="bk-hint" style={{ margin: 0 }}>Preis = Wochenpreis anteilig nach Tagen bis zum Termin, mindestens eine Woche, auf volle 5 € gerundet. 0 € blendet ein Paket aus.</p>}
      <label className="bk-check"><input type="checkbox" checked={ex.longterm_enabled} onChange={(e) => setEx({ ...ex, longterm_enabled: e.target.checked })} /><span>Langzeiterziehung auf meiner Buchungsseite anbieten</span></label>
      {ex.longterm_enabled && (
        <>
          <div className="bk-grid">
            {LONGTERM_PACKAGES.map((p) => (
              <label key={p.key}>{p.key} · {p.perWeek} Aufgabe{p.perWeek === 1 ? "" : "n"}/Woche · € pro Monat
                <input inputMode="decimal" value={euro(ex.longterm_prices[p.key])} onChange={(e) => setEx({ ...ex, longterm_prices: { ...ex.longterm_prices, [p.key]: cents(e.target.value) } })} />
              </label>
            ))}
          </div>
          <label>Hinweis unter den Paketen (optional)
            <textarea rows={2} maxLength={2000} value={ex.longterm_note} onChange={(e) => setEx({ ...ex, longterm_note: e.target.value })} placeholder="z. B. Weitere Cam-Sessions: 50 € pro Session (5–10 Minuten). Bezahlt wird immer im Voraus." />
          </label>
        </>
      )}
      <button type="button" className="bk-primary" disabled={saving} onClick={() => void save()}>{saving ? "Speichert …" : "Zusatz-Pakete speichern"}</button>
      <p className="bk-hint" style={{ margin: 0 }}>Kunden mit Vorbereitung und Langzeiterziehung verwaltest du unter <a href="/kalender/zusatzpakete" style={{ color: "#d6b56a" }}>Zusatz-Pakete</a>.</p>
    </section>
  );
}
