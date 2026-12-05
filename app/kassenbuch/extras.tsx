"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "../../lib/supabase/client";

/** Felder, die die Kassenbuch-Extras brauchen (Teilmenge von dom_cashbook_entries). */
export type CashEntry = {
  id: string;
  entry_type: "income" | "expense";
  source: string;
  booking_id: string | null;
  payment_date: string | null;
  appointment_date: string | null;
  starts_at: string | null;
  customer: string;
  studio: string;
  payment_method: string | null;
  planned_amount_cents: number;
  amount_cents: number;
  status: string;
  deposit_cents?: number | null;
  deposit_paid_at?: string | null;
  deposit_method?: string | null;
  rest_cents?: number | null;
  rest_paid_at?: string | null;
  rest_method?: string | null;
  booking_status?: string | null;
  session_type?: string | null;
};

export type TravelLeg = {
  id: string;
  travel_date: string;
  start_time: string | null;
  end_time: string | null;
  from_address: string;
  to_address: string;
  category: string;
  kilometres: number;
  note: string | null;
};

export const TRAVEL_CATEGORIES = ["Studio", "Hotel/Airbnb", "Content-Wohnung", "Heimfahrt", "Sonstiges"];

export const eur = (c: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((c || 0) / 100);
export const today = () => new Date().toISOString().slice(0, 10);
export const fmtDate = (v?: string | null) => (v ? new Intl.DateTimeFormat("de-DE").format(new Date(`${v}T12:00:00`)) : "—");
const km = (n: number) => `${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(n || 0)} km`;
const isCash = (m?: string | null) => (m || "").trim().toLowerCase() === "bar";
const inRange = (d: string | null | undefined, from: string, to: string) => Boolean(d && d >= from && d <= to);

/** Was eine Buchung noch offen hat (geplanter Preis minus bereits bezahlt). */
export const openBalance = (e: CashEntry) => Math.max(0, (e.planned_amount_cents || 0) - (e.amount_cents || 0));

/** Einzelposten Bargeld im Zeitraum: Anzahlungen, Restzahlungen und andere Bar-Einnahmen. */
export function cashItems(entries: CashEntry[], from: string, to: string) {
  const items: { key: string; date: string; customer: string; kind: string; amount: number; prepaidFor: string | null }[] = [];
  for (const e of entries) {
    if (e.entry_type !== "income") continue;
    if (e.source === "booking") {
      if ((e.deposit_cents || 0) > 0 && isCash(e.deposit_method) && inRange(e.deposit_paid_at, from, to))
        items.push({ key: `${e.id}:anz`, date: e.deposit_paid_at!, customer: e.customer, kind: "Anzahlung", amount: e.deposit_cents || 0, prepaidFor: null });
      if ((e.rest_cents || 0) > 0 && isCash(e.rest_method) && inRange(e.rest_paid_at, from, to))
        items.push({
          key: `${e.id}:rest`, date: e.rest_paid_at!, customer: e.customer, kind: "Restzahlung", amount: e.rest_cents || 0,
          prepaidFor: e.appointment_date && e.appointment_date > e.rest_paid_at! ? e.appointment_date : null,
        });
    } else if (isCash(e.payment_method) && inRange(e.payment_date, from, to) && e.amount_cents > 0) {
      items.push({ key: e.id, date: e.payment_date!, customer: e.customer, kind: sourceLabel(e.source), amount: e.amount_cents, prepaidFor: null });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

export const sourceLabel = (s: string) =>
  ({ booking: "Buchung", manual: "Manuell", money_slave: "Zahlsklave", studio_rent: "Studiomiete", tribute: "Tribute", store: "Store", gift: "Geschenk", gift_purchase: "Geschenkkauf", longterm: "Langzeiterziehung" } as Record<string, string>)[s] || s;

/** Monatszahlen wie bei Lady Vanillaice: Anzahlungen und Restzahlungen nach Zahlungsdatum im Monat. */
export function monthTotals(entries: CashEntry[], month: string) {
  const t = { deposits: 0, rests: 0, gifts: 0, otherIncome: 0, expenses: 0, giftPurchases: 0, cancelledDeposits: 0 };
  for (const e of entries) {
    if (e.entry_type === "income" && e.source === "booking") {
      if (e.deposit_paid_at?.startsWith(month)) {
        t.deposits += e.deposit_cents || 0;
        if (e.status === "cancelled") t.cancelledDeposits += e.deposit_cents || 0;
      }
      if (e.rest_paid_at?.startsWith(month)) t.rests += e.rest_cents || 0;
      continue;
    }
    const d = e.payment_date || e.appointment_date || "";
    if (!d.startsWith(month)) continue;
    if (e.entry_type === "income") {
      if (e.source === "gift") t.gifts += e.amount_cents;
      else t.otherIncome += e.amount_cents;
    } else {
      t.expenses += e.amount_cents;
      if (e.source === "gift_purchase") t.giftPurchases += e.amount_cents;
    }
  }
  const income = t.deposits + t.rests + t.gifts + t.otherIncome;
  return { ...t, income, balance: income - t.expenses };
}

export function CashRange({ entries }: { entries: CashEntry[] }) {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const end = to < from ? from : to;
  const items = useMemo(() => cashItems(entries, from, end), [entries, from, end]);
  const total = items.reduce((s, i) => s + i.amount, 0);
  const prepaid = items.filter((i) => i.prepaidFor).reduce((s, i) => s + i.amount, 0);
  return (
    <section className="cashPanel cashExtra">
      <div className="cashRange">
        <label>Bar erhalten von<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label>
        <label>bis<input type="date" value={end} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <strong>{eur(total)}</strong>
      </div>
      {prepaid > 0 && <p className="cashHint">Davon {eur(prepaid)} vorab bezahlt für spätere Termine. Ohne diese: {eur(total - prepaid)}.</p>}
      <details>
        <summary>Einzelposten anzeigen ({items.length})</summary>
        <div className="cashItems">
          {items.length === 0 && <p>Kein Bargeld in diesem Zeitraum.</p>}
          {items.map((i) => (
            <div key={i.key}>
              <span>{fmtDate(i.date)} · {i.customer} · {i.kind}{i.prepaidFor && <em> · vorab für Termin {fmtDate(i.prepaidFor)}</em>}</span>
              <span>{eur(i.amount)}</span>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

export function OpenBalances({ entries }: { entries: CashEntry[] }) {
  const todayKey = today();
  // Nur feste (bestätigte oder schon stattgefundene) Termine – keine Anfragen, Absagen oder „wartet auf Anzahlung“.
  const open = entries
    .filter((e) => e.entry_type === "income" && e.source === "booking" && (e.booking_status === "confirmed" || e.booking_status === "completed") && e.status !== "cancelled" && openBalance(e) > 0)
    .sort((a, b) => (a.appointment_date || "").localeCompare(b.appointment_date || ""));
  const overdue = open.filter((e) => (e.appointment_date || "") <= todayKey);
  const upcoming = open.filter((e) => (e.appointment_date || "") > todayKey);
  const sum = (l: CashEntry[]) => l.reduce((s, e) => s + openBalance(e), 0);
  const card = (e: CashEntry, late: boolean) => (
    <article key={e.id} className={`cashOpen ${late ? "late" : ""}`}>
      <div>
        <strong>{e.customer}</strong>
        <span>{fmtDate(e.appointment_date)}{e.starts_at ? ` · ${String(e.starts_at).slice(0, 5)} Uhr` : ""} · {e.session_type === "duo" ? "Duo" : "Session"}</span>
        <span>{e.studio}{e.rest_method ? ` · Rest per ${e.rest_method}` : ""}</span>
      </div>
      <div>
        <b>{eur(openBalance(e))}</b>
        {e.booking_id && <Link href={`/kalender/buchungen?id=${e.booking_id}`}>Bezahlt eintragen</Link>}
      </div>
    </article>
  );
  return (
    <section className="cashExtraStack">
      <div className="cashStats two">
        <article><span>Offen – Termin vorbei</span><strong>{eur(sum(overdue))}</strong></article>
        <article><span>Offen – kommende Termine</span><strong>{eur(sum(upcoming))}</strong></article>
      </div>
      <p className="cashHint">Alle Monate. „Bezahlt eintragen“ öffnet die Buchung; dort Betrag, Datum und Zahlungsart der Restzahlung speichern. Das Kassenbuch zieht automatisch nach.</p>
      <h2 className="cashSub late">Termin vorbei – Rest noch offen ({overdue.length})</h2>
      {overdue.length ? overdue.map((e) => card(e, true)) : <p className="cashHint">Nichts offen.</p>}
      <h2 className="cashSub">Kommende Termine ({upcoming.length})</h2>
      {upcoming.length ? upcoming.map((e) => card(e, false)) : <p className="cashHint">Keine kommenden Termine mit offenem Rest.</p>}
    </section>
  );
}

export function useTravelLog() {
  const [legs, setLegs] = useState<TravelLeg[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await createClient().from("dom_travel_log").select("*").order("travel_date", { ascending: true }).order("start_time", { ascending: true, nullsFirst: true });
    if (error) setError(`Fahrtenbuch: ${error.message}`);
    else setLegs(((data || []) as TravelLeg[]).map((l) => ({ ...l, kilometres: Number(l.kilometres) })));
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { legs, error, reload: load };
}

export function TravelLog({ month, legs, reload, studios }: { month: string; legs: TravelLeg[]; reload: () => Promise<void>; studios: string[] }) {
  const [date, setDate] = useState(today());
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [category, setCategory] = useState("Studio");
  const [kilometres, setKilometres] = useState("");
  const [note, setNote] = useState("");
  const [home, setHome] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { try { setHome(localStorage.getItem("hod-travel-home") || ""); } catch { /* ohne Speicher */ } }, []);
  const saveHome = (v: string) => { setHome(v); try { localStorage.setItem("hod-travel-home", v); } catch { /* ohne Speicher */ } };
  const monthLegs = legs.filter((l) => l.travel_date.startsWith(month));
  const total = monthLegs.reduce((s, l) => s + l.kilometres, 0);
  const addresses = useMemo(() => [...new Set([...studios, ...legs.flatMap((l) => [l.from_address, l.to_address])])].filter(Boolean).sort(), [legs, studios]);

  async function add() {
    setMsg("");
    const k = Number(kilometres.replace(",", "."));
    if (!from.trim() || !to.trim()) return setMsg("Bitte Start und Ziel angeben.");
    if (!Number.isFinite(k) || k < 0 || k > 5000) return setMsg("Bitte die Kilometer angeben (0–5000).");
    setBusy(true);
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from("dom_travel_log").insert({
      owner_id: auth.user?.id, travel_date: date, start_time: start || null, end_time: end || null,
      from_address: from.trim(), to_address: to.trim(), category, kilometres: Math.round(k * 10) / 10, note: note.trim() || null,
    });
    setBusy(false);
    if (error) return setMsg(`Fahrtenbuch: ${error.message}`);
    // Ziel wird Start der nächsten Fahrt (wie bei Lady Vanillaice).
    setFrom(to.trim()); setTo(""); setKilometres(""); setNote(""); setStart(""); setEnd("");
    await reload();
  }
  async function remove(id: string) {
    if (!confirm("Diese Fahrt löschen?")) return;
    const { error } = await createClient().from("dom_travel_log").delete().eq("id", id);
    if (error) setMsg(`Fahrtenbuch: ${error.message}`);
    await reload();
  }

  return (
    <section className="cashPanel cashExtra">
      <div className="cashPanelHead"><div><span className="cashEyebrow">FAHRTENBUCH</span><h2>Fahrt hinzufügen</h2></div><span>{km(total)} im Monat</span></div>
      <p className="cashHint">Start und Ziel frei wählen. Nach dem Speichern wird das Ziel als Start der nächsten Fahrt vorgeschlagen. Die Fahrten werden in deinem Konto gespeichert und sind auf allen Geräten da.</p>
      <datalist id="hod-travel-addresses">{addresses.map((a) => <option key={a} value={a} />)}</datalist>
      <div className="cashTravelGrid">
        <label>Fahrtdatum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Uhrzeit von<input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label>Uhrzeit bis<input type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <label>Ziel / Anlass<select value={category} onChange={(e) => setCategory(e.target.value)}>{TRAVEL_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="wide">Von – Adresse<input list="hod-travel-addresses" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="wide">Nach – Adresse<input list="hod-travel-addresses" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Kilometer<input inputMode="decimal" value={kilometres} onChange={(e) => setKilometres(e.target.value)} placeholder="z. B. 23,4" /></label>
        <label className="wide">Notiz<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></label>
      </div>
      <div className="cashChips">
        <button type="button" disabled={!home} onClick={() => setFrom(home)}>Von Zuhause</button>
        <button type="button" disabled={!home} onClick={() => { setTo(home); setCategory("Heimfahrt"); }}>Nach Hause</button>
        {legs.length > 0 && <button type="button" onClick={() => setFrom(legs[legs.length - 1].to_address)}>Weiter vom letzten Ziel</button>}
        {to.trim() && from.trim() && <a href={`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}`} target="_blank" rel="noreferrer">Route in Google Maps prüfen</a>}
        <button type="button" className="cashPrimary inline" disabled={busy} onClick={() => void add()}>{busy ? "Speichert …" : "Fahrt speichern"}</button>
      </div>
      <label className="cashHome">Meine Heimadresse (nur auf diesem Gerät gespeichert)<input value={home} onChange={(e) => saveHome(e.target.value)} placeholder="Straße, PLZ Ort" /></label>
      {msg && <div className="cashMessage">{msg}</div>}
      <div className="cashItems">
        {monthLegs.length === 0 && <p>Keine Fahrten im gewählten Monat.</p>}
        {monthLegs.map((l) => (
          <div key={l.id}>
            <span>{fmtDate(l.travel_date)}{l.start_time ? ` · ${l.start_time.slice(0, 5)}${l.end_time ? `–${l.end_time.slice(0, 5)}` : ""} Uhr` : ""} · {l.from_address} → {l.to_address} · {l.category}{l.note ? ` · ${l.note}` : ""}</span>
            <span>{km(l.kilometres)} <button type="button" onClick={() => void remove(l.id)} aria-label="Fahrt löschen">✕</button></span>
          </div>
        ))}
      </div>
    </section>
  );
}

const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
export function downloadCsv(name: string, head: string[], rows: unknown[][]) {
  const csv = [head, ...rows].map((r) => r.map(csvCell).join(";")).join("\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportTravelCsv(legs: TravelLeg[], month: string) {
  const list = legs.filter((l) => l.travel_date.startsWith(month));
  const total = list.reduce((s, l) => s + l.kilometres, 0);
  downloadCsv(
    `fahrtenbuch-${month}.csv`,
    ["Datum", "Von Uhrzeit", "Bis Uhrzeit", "Start", "Ziel", "Anlass", "Kilometer", "Notiz"],
    [
      ...list.map((l) => [l.travel_date, l.start_time?.slice(0, 5) || "", l.end_time?.slice(0, 5) || "", l.from_address, l.to_address, l.category, String(l.kilometres).replace(".", ","), l.note || ""]),
      ["Summe", "", "", "", "", "", String(Math.round(total * 10) / 10).replace(".", ","), ""],
    ],
  );
}
