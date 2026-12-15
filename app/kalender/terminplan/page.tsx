"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { berlinDateKey, eur, EXEMPTION_LABELS, ExemptionReason, formatDateLong, hm, STATUS_LABELS, BookingStatus } from "../../../lib/booking/pricing";
import { isFreePhase, minutesToHm, phaseDisplay, PlanPhase } from "../../../lib/booking/session-plan";
import "../booking/booking.css";

type Entry = {
  id: string;
  event_date: string;
  starts_at: string;
  ends_at: string;
  studio_name: string;
  duo_partner: string | null;
  requester_name: string;
  status: BookingStatus;
  session_type: "single" | "duo";
  duration_minutes: number | null;
  rest_time_minutes: number;
  rest_time_kind: string | null;
  price_cents: number | null;
  deposit_cents: number;
  deposit_status: string;
  deposit_exemption_reason: ExemptionReason | null;
  hold_until: string | null;
  rest_paid_cents: number;
  rest_paid_at: string | null;
  fully_paid: boolean;
  source: string;
  session_plan: PlanPhase[] | null;
  latex_cents: number;
  private_location: { name?: string; address?: string } | null;
  session_report: Record<string, string> | null;
  intake: Record<string, string> | null;
};

const ACTIVE = ["confirmed", "booked", "waiting_deposit", "completed"];
const shortDay = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });

function berlinNowMinutes() {
  const parts = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  return Number(parts.find((p) => p.type === "hour")?.value) * 60 + Number(parts.find((p) => p.type === "minute")?.value);
}

function restOpenCents(e: Entry) {
  const paidDeposit = e.deposit_status === "paid" ? e.deposit_cents : 0;
  return Math.max(0, (e.price_cents ?? 0) - paidDeposit - e.rest_paid_cents);
}

function endMinutes(e: Entry) {
  const start = Number(e.starts_at.slice(0, 2)) * 60 + Number(e.starts_at.slice(3, 5));
  return start + (e.duration_minutes ?? 60);
}

export default function TerminplanPage() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [showPast, setShowPast] = useState(false);
  const [, tick] = useState(0);
  const today = berlinDateKey(new Date());

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = "/anmelden?next=/kalender/terminplan";
      return;
    }
    const { data, error } = await supabase.rpc("get_my_creator_bookings");
    if (error) setMsg(error.message);
    setRows(((data || []) as Entry[]).filter((r) => ACTIVE.includes(r.status) && r.event_date));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [load]);

  const sorted = useMemo(() => [...rows].sort((a, b) => (a.event_date + a.starts_at).localeCompare(b.event_date + b.starts_at)), [rows]);
  const upcoming = sorted.filter((e) => e.event_date >= today && e.status !== "completed");
  const nextDay = upcoming[0]?.event_date ?? null;
  const nextDayEntries = nextDay ? upcoming.filter((e) => e.event_date === nextDay) : [];
  const openRest = sorted.filter((e) => ["confirmed", "booked", "completed"].includes(e.status) && e.event_date <= today && restOpenCents(e) > 0);
  const openRestSum = openRest.reduce((sum, e) => sum + restOpenCents(e), 0);
  const depositOpen = upcoming.filter((e) => e.deposit_status === "open" && e.deposit_cents > 0);
  const toClose = sorted.filter((e) => ["confirmed", "booked"].includes(e.status) && (e.event_date < today || (e.event_date === today && endMinutes(e) <= berlinNowMinutes())));

  const shown = showPast ? sorted : sorted.filter((e) => e.event_date >= today);
  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of shown) map.set(e.event_date, [...(map.get(e.event_date) ?? []), e]);
    return [...map.entries()];
  }, [shown]);

  async function copyDay(day: string, entries: Entry[]) {
    const lines = [`Tagesplan ${formatDateLong(day)}`, ""];
    for (const e of entries) {
      lines.push(`${hm(e.starts_at)}–${hm(e.ends_at)} Uhr · ${e.requester_name} · ${e.session_type === "duo" ? `Duo${e.duo_partner ? ` mit ${e.duo_partner}` : ""}` : "Single"}`);
      for (const p of e.session_plan ?? []) lines.push(`   ${minutesToHm(p.start)}–${minutesToHm(p.end)} ${phaseDisplay(p)}`);
      const place = e.private_location ? [e.private_location.name, e.private_location.address].filter(Boolean).join(", ") : e.studio_name;
      if (place) lines.push(`   Ort: ${place}`);
      if (restOpenCents(e) > 0) lines.push(`   Restzahlung offen: ${eur(restOpenCents(e))}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setMsg(`Tagesplan für ${formatDateLong(day)} kopiert.`);
    } catch {
      setMsg("Kopieren hat nicht geklappt.");
    }
  }

  return (
    <main style={{ minHeight: "100vh", background: "#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <div className="bk-admin" style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
        <header>
          <Link href="/kalender" style={{ color: "#d6b56a", textDecoration: "none" }}>← Kalender</Link>
          <span className="bk-eyebrow" style={{ marginTop: 18 }}>MEMBER OF THE HOUSE · TERMINPLAN</span>
          <h1 style={{ font: "42px Georgia,serif", margin: "8px 0" }}>Mein Terminplan</h1>
          <p style={{ color: "#aaa1ae", margin: 0 }}>Alle bestätigten und reservierten Termine nach Tag und Uhrzeit. <Link href="/kalender/buchungen" style={{ color: "#d6b56a" }}>Buchungen verwalten</Link> · <Link href="/kalender/zusatzpakete" style={{ color: "#d6b56a" }}>Heute zu tun (Vorbereitung &amp; Langzeiterziehung)</Link> · <Link href="/kalender/kunden" style={{ color: "#d6b56a" }}>Kunden</Link></p>
        </header>
        {msg && <p className="bk-card">{msg}</p>}

        <section className="bk-focus">
          <article className="bk-card wide">
            <span className="bk-eyebrow">{nextDay ? `${nextDay === today ? "HEUTE" : shortDay(nextDay).toUpperCase()} · ${nextDayEntries.length} TERMIN${nextDayEntries.length === 1 ? "" : "E"}` : "NÄCHSTE TERMINE"}</span>
            {loading ? <p className="bk-hint">Wird geladen …</p> : nextDayEntries.length ? (
              <ul>
                {nextDayEntries.map((e) => <li key={e.id}><span>{e.requester_name}</span><span>{hm(e.starts_at)} Uhr</span></li>)}
              </ul>
            ) : <p className="bk-hint">Keine Termine geplant.</p>}
          </article>
          <article className={`bk-card ${openRest.length ? "alert" : ""}`}>
            <span className="bk-eyebrow">RESTZAHLUNG OFFEN</span>
            <strong>{eur(openRestSum)}</strong>
            <p className="bk-hint">{openRest.length ? `${openRest.length} vergangene${openRest.length === 1 ? "r Termin" : " Termine"}` : "Alles bezahlt."}</p>
          </article>
          <article className={`bk-card ${depositOpen.length ? "warn" : ""}`}>
            <span className="bk-eyebrow">ANZAHLUNG OFFEN</span>
            <strong>{depositOpen.length}</strong>
            <p className="bk-hint">{depositOpen.length ? depositOpen.slice(0, 3).map((e) => e.requester_name).join(", ") : "Bei kommenden Terminen ist alles da."}</p>
          </article>
          {toClose.length > 0 && (
            <article className="bk-card alert wide">
              <span className="bk-eyebrow">NOCH ABSCHLIESSEN</span>
              <p className="bk-hint" style={{ marginTop: 6 }}>{toClose.length} vergangene{toClose.length === 1 ? "r Termin ist" : " Termine sind"} noch nicht abgeschlossen: {toClose.slice(0, 4).map((e) => `${e.requester_name} (${shortDay(e.event_date)})`).join(", ")}</p>
            </article>
          )}
        </section>

        <label className="bk-check" style={{ color: "#aaa1ae", fontSize: 13 }}>
          <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Vergangene Termine zeigen
        </label>

        {!loading && groups.length === 0 && <p className="bk-card bk-empty">Keine bestätigten Termine.</p>}
        {groups.map(([day, entries]) => (
          <section key={day} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, borderBottom: "1px solid #30283a", paddingBottom: 6 }}>
              <h2 style={{ font: "24px Georgia,serif", margin: 0, color: day === today ? "#d6b56a" : undefined }}>{day === today ? "Heute · " : ""}{formatDateLong(day)}</h2>
              <button type="button" className="bk-status" style={{ cursor: "pointer" }} onClick={() => void copyDay(day, entries)}>Tagesplan kopieren</button>
            </div>
            {entries.map((e) => <EntryCard key={e.id} e={e} today={today} />)}
          </section>
        ))}
      </div>
    </main>
  );
}

function EntryCard({ e, today }: { e: Entry; today: string }) {
  const now = berlinNowMinutes();
  const past = e.event_date < today || (e.event_date === today && endMinutes(e) <= now);
  const isToday = e.event_date === today;
  const plan = e.session_plan ?? [];
  const nextPart = isToday ? plan.find((p) => p.end > now) : undefined;
  const showNext = nextPart && nextPart !== plan[0];
  const rest = restOpenCents(e);
  const place = e.private_location ? [e.private_location.name, e.private_location.address].filter(Boolean).join(", ") : e.studio_name;
  const depositText = e.deposit_status === "exempt"
    ? `Keine Anzahlung (${EXEMPTION_LABELS[e.deposit_exemption_reason as ExemptionReason] ?? "Ausnahme"})`
    : e.deposit_status === "paid" ? `Anzahlung ${eur(e.deposit_cents)} ✓` : e.deposit_status === "open" && e.deposit_cents > 0 ? `Anzahlung ${eur(e.deposit_cents)} offen` : "Keine Anzahlung";
  const tone = e.status === "completed" ? "done" : past ? "overdue" : "";
  return (
    <Link href={`/kalender/buchungen?id=${e.id}`} className={`bk-plan-entry ${tone}`}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <strong style={{ fontSize: 18 }}>{e.requester_name}</strong>
        <em className={`bk-status ${e.status}`}>{STATUS_LABELS[e.status] ?? e.status}</em>
        <em className={`bk-badge ${e.deposit_status === "open" && e.deposit_cents > 0 ? "flex" : ""}`}>{depositText}</em>
        {e.source === "manual" && <em className="bk-badge">extern</em>}
      </div>
      <span className="bk-plan-type">{e.session_type === "duo" ? `Duo – mit ${e.duo_partner?.trim() || "Partnerin"}` : "Single"}{e.rest_time_minutes > 0 ? ` · Liegezeit ${e.rest_time_minutes} Min. ${e.rest_time_kind ?? ""}` : ""}{e.latex_cents > 0 ? ` · + Latex ${eur(e.latex_cents)}` : ""}</span>
      <span><small>Zeit:</small> {hm(e.starts_at)}–{hm(e.ends_at)} Uhr{e.duration_minutes ? ` · ${e.duration_minutes} Min.` : ""}</span>
      {plan.length > 0 && (
        <div className="bk-plan-phases">
          {showNext && <b>{nextPart.start <= now ? "Jetzt" : "Weiter um"} {minutesToHm(nextPart.start)} Uhr · {phaseDisplay(nextPart)}</b>}
          {plan.map((p, i) => (
            <span key={i} className={`${isToday && p.end <= now ? "gone" : ""} ${isFreePhase(p) ? "free" : p.kind === "session" ? "" : "gold"}`}>
              {minutesToHm(p.start)}–{minutesToHm(p.end)} Uhr · {phaseDisplay(p)}
            </span>
          ))}
        </div>
      )}
      {place && <span><small>Ort:</small> {place}</span>}
      <span><small>Gesamt:</small> {eur(e.price_cents)} · <small>Restzahlung:</small> {rest > 0 ? `${eur(rest)} offen` : e.rest_paid_cents > 0 ? `✓ bezahlt${e.rest_paid_at ? ` ${e.rest_paid_at.split("-").reverse().slice(0, 2).join(".")}.` : ""}` : "–"}</span>
      {e.intake?.health && <span className="warn"><small>Gesundheit:</small> {e.intake.health}</span>}
      {e.intake?.safeword && <span><small>Safeword:</small> {e.intake.safeword}</span>}
      {e.status === "completed" && <span className="ok">✓ Session abgeschlossen{e.session_report ? " · dokumentiert" : ""}</span>}
      {past && e.status !== "completed" && <span className="warn">Vorbei – bitte abschließen (Reiter „Abschluss“)</span>}
    </Link>
  );
}
