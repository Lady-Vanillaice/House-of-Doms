"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { eur, formatDateLong, hm } from "../../../lib/booking/pricing";
import {
  addOneMonth,
  berlinToday,
  DEFAULT_LONGTERM_PRICES,
  formatTaskDate,
  LONGTERM_PACKAGES,
  longtermTaskDates,
  normalizeExtras,
  prepDates,
} from "../../../lib/booking/extras";
import "../booking/booking.css";

type PrepClient = {
  booking_id: string;
  customer: string;
  customer_key: string;
  contact: string | null;
  event_date: string;
  starts_at: string;
  status: string;
  prep_package: string;
  prep_from: string | null;
  prep_cents: number;
  prep_status: string;
};
type Program = {
  id: string;
  customer_name: string;
  contact: string | null;
  package: string;
  starts_on: string;
  ends_on: string;
  tasks_done: number;
  tasks_done_as_of: string | null;
  note: string | null;
};
type Payment = { id: string; program_id: string; kind: string; paid_at: string; amount_cents: number; method: string | null; note: string | null };
type Idea = { ref: string; task_date: string; idea: string; done: boolean };

const METHODS = ["Überweisung", "PayPal", "Bar", "Revolut", "Sonstige"];
const toCents = (v: string) => Math.max(0, Math.round(Number(v.replace(",", ".")) * 100) || 0);
const waLink = (phone: string | null) => {
  const d = (phone || "").replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^00/, "").replace(/^0/, "49");
  return d.length >= 7 ? `https://wa.me/${d}` : null;
};

export default function ExtrasPage() {
  const [uid, setUid] = useState("");
  const [prep, setPrep] = useState<PrepClient[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [ideas, setIdeas] = useState<Record<string, Idea>>({});
  const [prices, setPrices] = useState<Record<string, number>>(DEFAULT_LONGTERM_PRICES);
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState<"heute" | "vorbereitung" | "langzeit">("heute");
  const today = berlinToday();

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = "/anmelden?next=/kalender/zusatzpakete";
      return;
    }
    setUid(auth.user.id);
    const [p, pr, pay, id, ex] = await Promise.all([
      supabase.rpc("get_my_prep_clients"),
      supabase.from("dom_longterm_programs").select("*").order("ends_on", { ascending: false }),
      supabase.from("dom_longterm_payments").select("*").order("paid_at"),
      supabase.from("dom_task_ideas").select("ref,task_date,idea,done"),
      supabase.rpc("get_creator_extras", { p_creator_id: auth.user.id }),
    ]);
    const err = p.error || pr.error || pay.error || id.error;
    if (err) setMsg(err.message);
    setPrep((p.data || []) as PrepClient[]);
    setPrograms((pr.data || []) as Program[]);
    setPayments((pay.data || []) as Payment[]);
    const map: Record<string, Idea> = {};
    for (const i of (id.data || []) as Idea[]) map[`${i.ref}|${i.task_date}`] = i;
    setIdeas(map);
    setPrices(normalizeExtras((ex.data || [])[0]).longterm_prices as Record<string, number>);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function saveIdea(ref: string, date: string, patch: Partial<Idea>) {
    const key = `${ref}|${date}`;
    const prev = ideas[key];
    const next: Idea = { ref, task_date: date, idea: patch.idea ?? prev?.idea ?? "", done: patch.done ?? prev?.done ?? false };
    setIdeas((m) => ({ ...m, [key]: next }));
    const { error } = await createClient().from("dom_task_ideas").upsert({ owner_id: uid, ...next, updated_at: new Date().toISOString() });
    if (error) setMsg(error.message);
  }

  const activePrep = prep.filter((c) => c.prep_status !== "done" && c.event_date >= today);
  const activePrograms = programs.filter((p) => p.ends_on >= today);
  const endedPrograms = programs.filter((p) => p.ends_on < today);

  // „Heute zu tun“: Nachrichten (Vorbereitung) und Aufgaben (Langzeiterziehung) für heute.
  const todayItems = useMemo(() => {
    const out: { ref: string; who: string; what: string; contact: string | null }[] = [];
    for (const c of activePrep.filter((c) => c.prep_status === "active"))
      if (prepDates(c.prep_package, c.prep_from ?? today, c.event_date).includes(today)) out.push({ ref: `prep:${c.booking_id}`, who: c.customer, what: `Vorbereitung ${c.prep_package} · Termin ${formatTaskDate(c.event_date)}`, contact: c.contact });
    for (const p of activePrograms)
      if (longtermTaskDates(p.package, p.starts_on, p.ends_on).includes(today)) out.push({ ref: `lz:${p.id}`, who: p.customer_name, what: `Langzeiterziehung ${p.package} · Aufgabe`, contact: p.contact });
    return out;
  }, [activePrep, activePrograms, today]);

  return (
    <main style={{ minHeight: "100vh", background: "#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <div className="bk-admin" style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        <header>
          <Link href="/kalender" style={{ color: "#d6b56a", textDecoration: "none" }}>← Kalender</Link>
          <span className="bk-eyebrow" style={{ marginTop: 18 }}>MEMBER OF THE HOUSE · ZUSATZ-PAKETE</span>
          <h1 style={{ font: "42px Georgia,serif", margin: "8px 0" }}>Vorbereitung &amp; Langzeiterziehung</h1>
          <p style={{ color: "#aaa1ae", margin: 0 }}>
            Nachrichten-Tage und Aufgaben-Tage mit deinen Ideen pro Tag. Zahlungen der Langzeiterziehung landen automatisch im <Link href="/kassenbuch" style={{ color: "#d6b56a" }}>Kassenbuch</Link>. Preise unter{" "}
            <Link href="/kalender/einstellungen" style={{ color: "#d6b56a" }}>Einstellungen</Link>.
          </p>
        </header>
        <div className="bk-tabs">
          {([["heute", `Heute (${todayItems.length})`], ["vorbereitung", `Vorbereitung (${activePrep.length})`], ["langzeit", `Langzeiterziehung (${activePrograms.length})`]] as const).map(([id, label]) => (
            <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        {msg && <p className="bk-card">{msg}</p>}

        {tab === "heute" && (
          <section className="bk-card" style={{ display: "grid", gap: 10 }}>
            <span className="bk-eyebrow">HEUTE ZU TUN · {formatTaskDate(today)}</span>
            {todayItems.length === 0 && <p className="bk-hint" style={{ margin: 0 }}>Heute keine Nachrichten oder Aufgaben fällig.</p>}
            {todayItems.map((t) => (
              <div key={t.ref} className="bk-extra-box">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <strong>{t.who}</strong>
                  <span className="bk-hint" style={{ margin: 0 }}>{t.what}</span>
                </div>
                <IdeaRow refKey={t.ref} date={today} idea={ideas[`${t.ref}|${today}`]} onSave={saveIdea} contact={t.contact} highlight />
              </div>
            ))}
          </section>
        )}

        {tab === "vorbereitung" && (
          <section style={{ display: "grid", gap: 12 }}>
            {activePrep.length === 0 && <p className="bk-card">Keine laufende oder angefragte Vorbereitung. Gäste wählen sie beim Buchen oder später unter „Meine Buchungen“.</p>}
            {activePrep.map((c) => {
              const dates = prepDates(c.prep_package, c.prep_from ?? today, c.event_date);
              const ref = `prep:${c.booking_id}`;
              return (
                <article key={c.booking_id} className="bk-card" style={{ display: "grid", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <div>
                      <strong style={{ fontSize: 18 }}>{c.customer}</strong>
                      <div className="bk-hint" style={{ margin: 0 }}>Termin {formatDateLong(c.event_date)} · {hm(c.starts_at)} Uhr · Paket {c.prep_package} · {eur(c.prep_cents)}</div>
                    </div>
                    <em className={`bk-badge ${c.prep_status === "requested" ? "flex" : ""}`}>{c.prep_status === "requested" ? "wartet auf Zahlung" : "läuft"}</em>
                  </div>
                  <div className="bk-row-actions">
                    <Link className="bk-chip" href={`/kalender/buchungen?id=${c.booking_id}`}>Buchung öffnen</Link>
                    <Link className="bk-chip" href={`/kalender/kunden?key=${encodeURIComponent(c.customer_key)}`}>Kundenkarte</Link>
                    {waLink(c.contact) && <a className="bk-chip" href={waLink(c.contact)!} target="_blank" rel="noreferrer">WhatsApp</a>}
                  </div>
                  <div className="bk-days">
                    {dates.map((d) => <IdeaRow key={d} refKey={ref} date={d} idea={ideas[`${ref}|${d}`]} onSave={saveIdea} highlight={d === today} past={d < today} />)}
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {tab === "langzeit" && (
          <section style={{ display: "grid", gap: 12 }}>
            <NewProgram uid={uid} prices={prices} onDone={async (m) => { setMsg(m); await load(); }} />
            {activePrograms.map((p) => (
              <ProgramCard key={p.id} p={p} payments={payments.filter((x) => x.program_id === p.id)} ideas={ideas} saveIdea={saveIdea} uid={uid} today={today} prices={prices} onChanged={async (m) => { setMsg(m); await load(); }} />
            ))}
            {endedPrograms.length > 0 && (
              <details className="bk-card">
                <summary style={{ cursor: "pointer", color: "#d6b56a" }}>Abgelaufene Langzeiterziehungen ({endedPrograms.length})</summary>
                <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
                  {endedPrograms.map((p) => (
                    <ProgramCard key={p.id} p={p} payments={payments.filter((x) => x.program_id === p.id)} ideas={ideas} saveIdea={saveIdea} uid={uid} today={today} prices={prices} onChanged={async (m) => { setMsg(m); await load(); }} />
                  ))}
                </div>
              </details>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function IdeaRow({ refKey, date, idea, onSave, contact, highlight, past }: { refKey: string; date: string; idea?: Idea; onSave: (ref: string, date: string, patch: Partial<Idea>) => Promise<void>; contact?: string | null; highlight?: boolean; past?: boolean }) {
  const [text, setText] = useState(idea?.idea ?? "");
  useEffect(() => setText(idea?.idea ?? ""), [idea?.idea]);
  const wa = contact ? waLink(contact) : null;
  return (
    <div className={`bk-day ${highlight ? "today" : ""} ${past ? "past" : ""}`}>
      <span>{formatTaskDate(date)}</span>
      <input type="text" value={text} placeholder="Idee / Aufgabe für diesen Tag" maxLength={2000} onChange={(e) => setText(e.target.value)} onBlur={() => text !== (idea?.idea ?? "") && void onSave(refKey, date, { idea: text })} />
      <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
        {wa && <a href={wa} target="_blank" rel="noreferrer" style={{ color: "#d6b56a", fontSize: 12 }}>WhatsApp</a>}
        <label className="bk-check" style={{ margin: 0 }}><input type="checkbox" checked={Boolean(idea?.done)} onChange={(e) => void onSave(refKey, date, { done: e.target.checked, idea: text })} /> erledigt</label>
      </span>
    </div>
  );
}

function NewProgram({ uid, prices, onDone }: { uid: string; prices: Record<string, number>; onDone: (m: string) => Promise<void> }) {
  const today = berlinToday();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [pkg, setPkg] = useState("Basis");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addOneMonth(today));
  const [amount, setAmount] = useState(String((prices.Basis ?? 0) / 100));
  const [method, setMethod] = useState("Überweisung");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  async function save() {
    setErr("");
    if (!name.trim()) return setErr("Bitte einen Namen angeben.");
    if (end <= start) return setErr("„Laufzeit bis“ muss nach dem Start liegen.");
    const supabase = createClient();
    const { data, error } = await supabase
      .from("dom_longterm_programs")
      .insert({ owner_id: uid, customer_name: name.trim(), contact: contact.trim() || null, package: pkg, starts_on: start, ends_on: end, note: note.trim() || null })
      .select("id")
      .single();
    if (error) return setErr(error.message);
    if (toCents(amount) > 0) {
      const { error: e2 } = await supabase.from("dom_longterm_payments").insert({ program_id: data.id, owner_id: uid, kind: "Paket", paid_at: start, amount_cents: toCents(amount), method });
      if (e2) return setErr(e2.message);
    }
    setName(""); setContact(""); setNote("");
    await onDone("Langzeiterziehung angelegt. Die Zahlung steht im Kassenbuch.");
  }
  return (
    <details className="bk-card">
      <summary style={{ cursor: "pointer", color: "#d6b56a" }}>+ Neue Langzeiterziehung eintragen</summary>
      <div className="bk-grid" style={{ marginTop: 12 }}>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
        <label>Kontakt (Telefon, optional)<input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={200} /></label>
        <label>Paket
          <select value={pkg} onChange={(e) => { setPkg(e.target.value); if (prices[e.target.value]) setAmount(String(prices[e.target.value] / 100)); }}>
            {LONGTERM_PACKAGES.map((p) => <option key={p.key}>{p.key}</option>)}
            <option>Individuell</option>
          </select>
        </label>
        <label>Bezahlt am / Start<input type="date" value={start} onChange={(e) => { setStart(e.target.value); setEnd(addOneMonth(e.target.value)); }} /></label>
        <label>Laufzeit bis<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <label>Betrag in €<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>Zahlungsart<select value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Notiz<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} /></label>
      </div>
      {err && <p className="bk-error">{err}</p>}
      <button type="button" className="bk-primary" style={{ marginTop: 10 }} onClick={() => void save()}>Speichern</button>
    </details>
  );
}

function ProgramCard({ p, payments, ideas, saveIdea, uid, today, prices, onChanged }: {
  p: Program; payments: Payment[]; ideas: Record<string, Idea>; saveIdea: (ref: string, date: string, patch: Partial<Idea>) => Promise<void>;
  uid: string; today: string; prices: Record<string, number>; onChanged: (m: string) => Promise<void>;
}) {
  const ref = `lz:${p.id}`;
  const dates = longtermTaskDates(p.package, p.starts_on, p.ends_on);
  const doneByIdeas = dates.filter((d) => ideas[`${ref}|${d}`]?.done).length;
  const dueSoFar = dates.filter((d) => d <= today).length;
  const sum = payments.reduce((s, x) => s + x.amount_cents, 0);
  const [showAll, setShowAll] = useState(false);
  const [kind, setKind] = useState("Upgrade");
  const [paidAt, setPaidAt] = useState(today);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Überweisung");
  const [err, setErr] = useState("");
  const upcoming = showAll ? dates : dates.filter((d) => d >= today).slice(0, 8);

  async function addPayment(extendMonth = false) {
    setErr("");
    const supabase = createClient();
    if (extendMonth) {
      const { error } = await supabase.from("dom_longterm_programs").update({ ends_on: addOneMonth(p.ends_on), updated_at: new Date().toISOString() }).eq("id", p.id);
      if (error) return setErr(error.message);
    }
    const cents = toCents(amount || (extendMonth ? String((prices[p.package] ?? 0) / 100) : "0"));
    if (cents > 0) {
      const { error } = await supabase.from("dom_longterm_payments").insert({ program_id: p.id, owner_id: uid, kind: extendMonth ? "Verlängerung" : kind, paid_at: paidAt, amount_cents: cents, method });
      if (error) return setErr(error.message);
    }
    setAmount("");
    await onChanged(extendMonth ? "Um einen Monat verlängert." : "Zahlung eingetragen.");
  }
  async function update(patch: Partial<Program>, m: string) {
    const { error } = await createClient().from("dom_longterm_programs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", p.id);
    if (error) setErr(error.message);
    else await onChanged(m);
  }
  async function remove() {
    if (!confirm(`Langzeiterziehung von ${p.customer_name} mit allen Zahlungen löschen? Die Kassenbuch-Einträge werden ebenfalls entfernt.`)) return;
    const { error } = await createClient().from("dom_longterm_programs").delete().eq("id", p.id);
    if (error) setErr(error.message);
    else await onChanged("Gelöscht.");
  }
  async function removePayment(id: string) {
    if (!confirm("Diese Zahlung löschen? Der Kassenbuch-Eintrag wird ebenfalls entfernt.")) return;
    const { error } = await createClient().from("dom_longterm_payments").delete().eq("id", id);
    if (error) setErr(error.message);
    else await onChanged("Zahlung gelöscht.");
  }

  return (
    <article className="bk-card" style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontSize: 18 }}>{p.customer_name}</strong>
          <div className="bk-hint" style={{ margin: 0 }}>
            Paket {p.package} · {formatDateLong(p.starts_on)} bis {formatDateLong(p.ends_on)} · bezahlt {eur(sum)}
          </div>
        </div>
        <em className={`bk-badge ${p.ends_on < today ? "" : "flex"}`}>{p.ends_on < today ? "abgelaufen" : "läuft"}</em>
      </div>
      <div className="bk-hint" style={{ margin: 0 }}>
        Aufgaben: {dates.length} in der Laufzeit · {dueSoFar} bis heute fällig · {Math.max(doneByIdeas, p.tasks_done)} erledigt
      </div>
      <div className="bk-row-actions">
        {waLink(p.contact) && <a className="bk-chip" href={waLink(p.contact)!} target="_blank" rel="noreferrer">WhatsApp</a>}
        <select value={p.package} onChange={(e) => void update({ package: e.target.value }, "Paket geändert.")} style={{ padding: "6px 10px", background: "#141118", color: "#f7f2f8", border: "1px solid #30283a", borderRadius: 999 }}>
          {LONGTERM_PACKAGES.map((x) => <option key={x.key}>{x.key}</option>)}
          <option>Individuell</option>
        </select>
        <button type="button" className="bk-chip" onClick={() => void addPayment(true)}>+1 Monat verlängern</button>
        <button type="button" className="bk-chip" onClick={() => void remove()}>Löschen</button>
      </div>
      {p.note && <p className="bk-hint" style={{ margin: 0 }}>{p.note}</p>}

      <div className="bk-days">
        {upcoming.map((d) => <IdeaRow key={d} refKey={ref} date={d} idea={ideas[`${ref}|${d}`]} onSave={saveIdea} highlight={d === today} past={d < today} />)}
        {dates.length > upcoming.length && <button type="button" className="bk-chip" style={{ justifySelf: "start" }} onClick={() => setShowAll(true)}>Alle {dates.length} Aufgaben-Tage zeigen</button>}
      </div>

      <details>
        <summary style={{ cursor: "pointer", color: "#d6b56a", fontSize: 13 }}>Zahlungen ({payments.length}) · Upgrade/Nachzahlung eintragen</summary>
        <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
          {payments.map((x) => (
            <div key={x.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
              <span>{formatTaskDate(x.paid_at)} {x.paid_at.slice(0, 4)} · {x.kind}{x.method ? ` · ${x.method}` : ""}</span>
              <span>{eur(x.amount_cents)} <button type="button" onClick={() => void removePayment(x.id)} style={{ background: "none", border: 0, color: "#e1576c", cursor: "pointer" }}>✕</button></span>
            </div>
          ))}
          <div className="bk-grid">
            <label>Art<select value={kind} onChange={(e) => setKind(e.target.value)}>{["Upgrade", "Verlängerung", "Cam-Session", "Sonstiges", "Paket"].map((k) => <option key={k}>{k}</option>)}</select></label>
            <label>Bezahlt am<input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></label>
            <label>Betrag in €<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label>Zahlungsart<select value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
          </div>
          <button type="button" className="bk-primary" onClick={() => void addPayment(false)} disabled={!toCents(amount)}>Zahlung speichern</button>
        </div>
      </details>
      {err && <p className="bk-error">{err}</p>}
    </article>
  );
}
