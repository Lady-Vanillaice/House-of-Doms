"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import "./payouts.css";

type Schedule = "weekly" | "biweekly" | "monthly";
type Method = "sepa" | "paypal" | "paxum";
type Settings = {
  schedule: Schedule; method: Method; account_holder: string; iban: string; bic: string;
  paypal_email: string; paxum_email: string; min_payout_cents: number;
};
type Earning = { event_id: number; kind: string; description: string; occurred_at: string; event_type: string; gross_cents: number; platform_fee_cents: number; net_cents: number };
type Payout = { id: string; period_start: string; period_end: string; payout_cents: number; status: string; paid_at: string | null };

const EMPTY: Settings = { schedule: "weekly", method: "sepa", account_holder: "", iban: "", bic: "", paypal_email: "", paxum_email: "", min_payout_cents: 5000 };
const SCHEDULES: [Schedule, string, string][] = [
  ["weekly", "Wöchentlich", "Jeden Montag"],
  ["biweekly", "Alle zwei Wochen", "Jeden zweiten Montag"],
  ["monthly", "Monatlich", "Am 1. des Monats"],
];
const KIND: Record<string, string> = { subscription: "Abo", media: "Inhalt", booking_deposit: "Studio-Anzahlung" };
const eur = (c: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((c || 0) / 100);
const day = (d: Date) => d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });

function nextPayoutDate(schedule: Schedule, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (schedule === "monthly") return new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const add = ((8 - d.getDay()) % 7) || 7; // nächster Montag
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
  if (schedule === "biweekly") {
    // gerade Kalenderwochen
    const week = Math.floor((monday.getTime() - new Date(2024, 0, 1).getTime()) / (7 * 864e5));
    if (week % 2 !== 0) monday.setDate(monday.getDate() + 7);
  }
  return monday;
}

function validIban(raw: string) {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const v = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of v) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

export default function PayoutsPage() {
  const [state, setState] = useState<"loading" | "denied" | "ready">("loading");
  const [form, setForm] = useState<Settings>(EMPTY);
  const [earnings, setEarnings] = useState<Earning[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const s = createClient();
      const { data: auth } = await s.auth.getUser();
      if (!auth.user) { window.location.href = "/anmelden?next=/auszahlungen"; return; }
      const { data: isDom } = await s.rpc("cashbook_is_dom");
      if (!isDom) { setState("denied"); return; }
      const [{ data: st }, { data: ea }, { data: po }] = await Promise.all([
        s.from("creator_payout_settings").select("*").eq("creator_id", auth.user.id).maybeSingle(),
        s.rpc("get_my_online_earnings", { p_from: null, p_to: null }),
        s.from("creator_payouts").select("id,period_start,period_end,payout_cents,status,paid_at").order("period_end", { ascending: false }).limit(50),
      ]);
      if (st) {
        setForm({
          schedule: st.schedule, method: st.method, account_holder: st.account_holder || "", iban: st.iban || "", bic: st.bic || "",
          paypal_email: st.paypal_email || "", paxum_email: st.paxum_email || "", min_payout_cents: st.min_payout_cents ?? 5000,
        });
      }
      setEarnings((ea || []) as Earning[]);
      setPayouts((po || []) as Payout[]);
      setState("ready");
    })();
  }, []);

  const totals = useMemo(() => {
    const net = earnings.reduce((a, e) => a + e.net_cents, 0);
    const gross = earnings.reduce((a, e) => a + e.gross_cents, 0);
    const fee = earnings.reduce((a, e) => a + e.platform_fee_cents, 0);
    const paid = payouts.filter((p) => p.status === "paid").reduce((a, p) => a + p.payout_cents, 0);
    return { gross, fee, net, paid, open: net - paid };
  }, [earnings, payouts]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMessage("");
    if (form.method === "sepa") {
      if (!form.account_holder.trim()) return setMessage("Bitte die Kontoinhaberin eintragen.");
      if (!validIban(form.iban)) return setMessage("Die IBAN ist nicht gültig. Bitte prüfen.");
    }
    if (form.method === "paypal" && !/^\S+@\S+\.\S+$/.test(form.paypal_email)) return setMessage("Bitte eine gültige PayPal-E-Mail eintragen.");
    if (form.method === "paxum" && !/^\S+@\S+\.\S+$/.test(form.paxum_email)) return setMessage("Bitte eine gültige Paxum-E-Mail eintragen.");
    setSaving(true);
    const s = createClient();
    const { data: auth } = await s.auth.getUser();
    const { error } = await s.from("creator_payout_settings").upsert({
      creator_id: auth.user?.id,
      schedule: form.schedule,
      method: form.method,
      account_holder: form.account_holder.trim() || null,
      iban: form.iban.replace(/\s+/g, "").toUpperCase() || null,
      bic: form.bic.trim().toUpperCase() || null,
      paypal_email: form.paypal_email.trim() || null,
      paxum_email: form.paxum_email.trim() || null,
      min_payout_cents: Math.max(0, Math.round(form.min_payout_cents)),
      updated_at: new Date().toISOString(),
    });
    setSaving(false);
    setMessage(error ? `Speichern fehlgeschlagen: ${error.message}` : "Gespeichert.");
  }

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => ({ ...f, [k]: v }));

  if (state === "loading") return <main className="poPage"><p>Auszahlungen werden geladen …</p></main>;
  if (state === "denied") return <main className="poPage"><p>Dieser Bereich ist nur für Members of the House.</p></main>;

  const next = nextPayoutDate(form.schedule);
  return (
    <main className="poPage">
      <header className="poHero">
        <Link href="/kassenbuch">← Finanzen</Link>
        <span className="poEyebrow">AUSZAHLUNGEN</span>
        <h1>Dein Geld aus Online-Zahlungen</h1>
        <p>Hier landen alle Zahlungen, die Kundinnen und Kunden online über House of Doms leisten (Abos, Inhalte, Anzahlungen). Du bestimmst, wie oft und wohin ausgezahlt wird.</p>
      </header>

      <section className="poStats">
        <article><span>Umsatz</span><strong>{eur(totals.gross)}</strong></article>
        <article><span>Plattformabgabe</span><strong>{eur(totals.fee)}</strong></article>
        <article><span>Bereits ausgezahlt</span><strong>{eur(totals.paid)}</strong></article>
        <article className="poHighlight"><span>Offen für dich</span><strong>{eur(totals.open)}</strong><small>Nächste Auszahlung: {day(next)}{totals.open < form.min_payout_cents ? ` (ab ${eur(form.min_payout_cents)})` : ""}</small></article>
      </section>

      <section className="poGrid">
        <form className="poCard" onSubmit={save}>
          <span className="poEyebrow">EINSTELLUNGEN</span>
          <h2>Wie oft möchtest du Geld bekommen?</h2>
          <div className="poChoices">
            {SCHEDULES.map(([k, label, hint]) => (
              <label key={k} className={form.schedule === k ? "on" : ""}>
                <input type="radio" name="schedule" checked={form.schedule === k} onChange={() => set("schedule", k)} />
                <b>{label}</b><small>{hint}</small>
              </label>
            ))}
          </div>
          <label>Mindestbetrag für eine Auszahlung (€)
            <input inputMode="decimal" value={String(form.min_payout_cents / 100)} onChange={(e) => set("min_payout_cents", Math.round((Number(e.target.value.replace(",", ".")) || 0) * 100))} />
          </label>
          <h2>Wohin?</h2>
          <div className="poChoices">
            {([["sepa", "Bankkonto (SEPA)"], ["paypal", "PayPal"], ["paxum", "Paxum"]] as [Method, string][]).map(([k, label]) => (
              <label key={k} className={form.method === k ? "on" : ""}>
                <input type="radio" name="method" checked={form.method === k} onChange={() => set("method", k)} />
                <b>{label}</b>
              </label>
            ))}
          </div>
          {form.method === "sepa" && <>
            <label>Kontoinhaberin<input value={form.account_holder} onChange={(e) => set("account_holder", e.target.value)} autoComplete="name" /></label>
            <label>IBAN<input value={form.iban} onChange={(e) => set("iban", e.target.value)} placeholder="DE00 0000 0000 0000 0000 00" /></label>
            <label>BIC (bei Konten außerhalb der EU)<input value={form.bic} onChange={(e) => set("bic", e.target.value)} /></label>
          </>}
          {form.method === "paypal" && <label>PayPal-E-Mail<input type="email" value={form.paypal_email} onChange={(e) => set("paypal_email", e.target.value)} /></label>}
          {form.method === "paxum" && <label>Paxum-E-Mail<input type="email" value={form.paxum_email} onChange={(e) => set("paxum_email", e.target.value)} /></label>}
          <button className="poPrimary" disabled={saving}>{saving ? "Speichert …" : "Speichern"}</button>
          {message && <p className="poMessage">{message}</p>}
          <small className="poHint">Die Gebühr des Zahlungsanbieters wird laut <Link href="/gebuehrenmodell">Gebührenmodell</Link> bei der Auszahlung abgezogen.</small>
        </form>

        <section className="poCard">
          <span className="poEyebrow">BUCHUNGEN</span>
          <h2>Online-Einnahmen</h2>
          {earnings.length === 0 ? <p className="poEmpty">Noch keine Online-Zahlungen.</p> : (
            <ul className="poList">
              {earnings.map((e) => (
                <li key={e.event_id} className={e.gross_cents < 0 ? "neg" : ""}>
                  <div><b>{KIND[e.kind] || e.kind}{e.event_type === "RenewalSuccess" ? " · Verlängerung" : e.gross_cents < 0 ? " · Erstattung" : ""}</b><small>{e.description}</small><small>{new Date(e.occurred_at).toLocaleString("de-DE")}</small></div>
                  <div><strong>{eur(e.net_cents)}</strong><small>{eur(e.gross_cents)} − {eur(e.platform_fee_cents)}</small></div>
                </li>
              ))}
            </ul>
          )}
          {payouts.length > 0 && <>
            <h2>Auszahlungen</h2>
            <ul className="poList">
              {payouts.map((p) => (
                <li key={p.id}>
                  <div><b>{new Date(p.period_start).toLocaleDateString("de-DE")} – {new Date(p.period_end).toLocaleDateString("de-DE")}</b><small>{p.status === "paid" ? `Ausgezahlt ${p.paid_at ? new Date(p.paid_at).toLocaleDateString("de-DE") : ""}` : p.status === "held" ? "Zurückgehalten" : "In Bearbeitung"}</small></div>
                  <div><strong>{eur(p.payout_cents)}</strong></div>
                </li>
              ))}
            </ul>
          </>}
        </section>
      </section>
    </main>
  );
}
