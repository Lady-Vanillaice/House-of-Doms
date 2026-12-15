"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "../../../lib/supabase/client";
import {
  berlinDateKey,
  BookingStatus,
  DepositStatus,
  eur,
  EXEMPTION_LABELS,
  ExemptionReason,
  formatDateLong,
  hm,
  holdRemaining,
  STATUS_LABELS,
} from "../../../lib/booking/pricing";
import { minutesToHm, phaseDisplay, type PlanPhase } from "../../../lib/booking/session-plan";
import { customerKeyOf } from "../../../lib/booking/customers";
import { DuoReplyLink, FollowupTask, PrepAdmin, CustomerHistory, LatexSurcharge, LocationEditor, ManualBookingForm, PlanEditor, Reschedule, SessionClosure } from "./detail-parts";
import "../booking/booking.css";

type Row = {
  id: string;
  event_date: string;
  starts_at: string;
  ends_at: string;
  studio_name: string;
  session_mode: string;
  duo_partner: string | null;
  requester_name: string;
  status: BookingStatus;
  note: string | null;
  dom_note: string | null;
  session_type: "single" | "duo";
  duration_minutes: number | null;
  rest_time_minutes: number;
  rest_time_kind: string | null;
  session_price_cents: number | null;
  rest_time_price_cents: number;
  price_cents: number | null;
  deposit_cents: number;
  deposit_status: DepositStatus;
  deposit_method: string | null;
  deposit_paid_at: string | null;
  deposit_exemption_reason: ExemptionReason | null;
  hold_until: string | null;
  rest_paid_cents: number;
  rest_method: string | null;
  rest_paid_at: string | null;
  fully_paid: boolean;
  intake: Record<string, string> | null;
  requested_at: string;
  updated_at: string;
  requester_id: string | null;
  source: "platform" | "manual";
  guest_email: string | null;
  guest_contact: string | null;
  session_plan: PlanPhase[] | null;
  latex_cents: number;
  private_location: { name?: string; address?: string; notes?: string } | null;
  session_report: Record<string, string> | null;
  completed_at: string | null;
};

type Tab = "open" | "deposit" | "confirmed" | "archive";
const TABS: Array<[Tab, string]> = [["open", "Anfragen"], ["deposit", "Anzahlung ausstehend"], ["confirmed", "Bestätigt"], ["archive", "Archiv"]];
const INTAKE_LABELS: Record<string, string> = {
  play_world: "Spielwelt / Thema",
  experience: "Erfahrung",
  preferences: "Vorlieben & Wünsche",
  taboos: "Tabus & Grenzen",
  health: "Gesundheitliche Hinweise",
  safeword: "Safeword",
  rest_time_note: "Hinweis zur Liegezeit",
  duration_choice: "Dauer-Auswahl",
  alt_date: "Ausweichtermin Datum",
  alt_time: "Ausweichtermin Uhrzeit",
  alt_note: "Ausweichtermin Hinweis",
  outfit: "Outfit",
  source: "Woher",
};
const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const toCents = (value: string) => Math.round(Number(value.replace(",", ".") || 0) * 100);

export default function Page() {
  return (
    <Suspense fallback={<main className="calendarPage">Buchungen werden geladen …</main>}>
      <BookingsAdmin />
    </Suspense>
  );
}

function tabOf(row: Row, today: string): Tab {
  if (row.status === "requested") return "open";
  if (row.status === "waiting_deposit") return "deposit";
  if ((row.status === "confirmed" || row.status === "booked") && row.event_date >= today) return "confirmed";
  return "archive";
}

function BookingsAdmin() {
  const params = useSearchParams();
  const [rows, setRows] = useState<Row[]>([]);
  const [holdHours, setHoldHours] = useState(24);
  const [tab, setTab] = useState<Tab>("open");
  const [selectedId, setSelectedId] = useState<string>(params.get("id") || "");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const today = berlinDateKey(new Date());

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = "/anmelden?next=/kalender/buchungen";
      return;
    }
    const { data, error } = await supabase.rpc("get_my_creator_bookings");
    if (error) setMsg(error.message);
    else setRows((data || []) as Row[]);
    const { data: settings } = await supabase.rpc("get_my_booking_settings");
    if (settings?.reservation_hold_hours) setHoldHours(settings.reservation_hold_hours);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const wanted = params.get("id");
    const row = rows.find((r) => r.id === wanted);
    if (row) setTab(tabOf(row, today));
  }, [rows, params, today]);

  const visible = useMemo(() => {
    const list = rows.filter((r) => tabOf(r, today) === tab);
    return tab === "archive" ? list : [...list].sort((a, b) => (a.event_date + a.starts_at).localeCompare(b.event_date + b.starts_at));
  }, [rows, tab, today]);
  const current = rows.find((r) => r.id === selectedId) ?? visible[0];

  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (!current) return;
    setMsg("");
    const supabase = createClient();
    const { error } = await supabase.rpc("creator_update_booking", { p_booking_id: current.id, p_action: action, ...extra });
    if (error) {
      setMsg(error.message);
      return;
    }
    setMsg("Gespeichert.");
    await load();
  }

  return (
    <main className="calendarPage" style={{ minHeight: "100vh", background: "#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <header style={{ maxWidth: 1440, margin: "0 auto 20px" }}>
        <Link href="/kalender" style={{ color: "#d6b56a", textDecoration: "none" }}>← Kalender</Link>
        <span className="bk-eyebrow" style={{ marginTop: 18 }}>MEMBER OF THE HOUSE · BUCHUNGEN</span>
        <h1 style={{ font: "42px Georgia,serif", margin: "8px 0" }}>Buchungen verwalten</h1>
        <p style={{ color: "#aaa1ae", margin: 0 }}>
          Anfragen bestätigen, reservieren oder ablehnen, Anzahlung und Restzahlung eintragen. <Link href="/kalender/terminplan" style={{ color: "#d6b56a" }}>Terminplan</Link> · <Link href="/kalender/kunden" style={{ color: "#d6b56a" }}>Kunden</Link> · <Link href="/kalender/einstellungen" style={{ color: "#d6b56a" }}>Preise &amp; Einstellungen</Link>
        </p>
      </header>
      <div style={{ maxWidth: 1440, margin: "0 auto 14px" }}>
        <ManualBookingForm onDone={async (m) => { setMsg(m); await load(); }} />
      </div>
      {msg && <p className="bk-card" style={{ maxWidth: 1440, margin: "0 auto 14px" }}>{msg}</p>}
      <div className="bk-admin bk-admin-layout">
        <aside className="bk-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { setTab(key); setSelectedId(""); }}
                className="bk-status"
                style={{ cursor: "pointer", background: tab === key ? "rgba(214,181,106,.18)" : "transparent", color: tab === key ? "#d6b56a" : undefined }}
              >
                {label} ({rows.filter((r) => tabOf(r, today) === key).length})
              </button>
            ))}
          </div>
          {loading && <p>Wird geladen …</p>}
          {!loading && visible.length === 0 && <p className="bk-empty">Keine Buchungen in diesem Bereich.</p>}
          {visible.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedId(r.id)}
              className="bk-slot"
              style={{ textAlign: "left", cursor: "pointer", color: "inherit", outline: current?.id === r.id ? "2px solid #d6b56a" : undefined }}
            >
              <div>
                <strong>{r.event_date.split("-").reverse().join(".")} · {hm(r.starts_at)}–{hm(r.ends_at)}</strong>
                <span>{r.requester_name} · {r.session_type === "duo" ? "Duo" : "Single"}{r.rest_time_minutes > 0 ? " · Liegezeit" : ""}{r.source === "manual" ? " · extern" : ""}</span>
              </div>
              <em className={`bk-status ${r.status}`}>{STATUS_LABELS[r.status] ?? r.status}</em>
            </button>
          ))}
        </aside>
        {current ? <Detail key={`${current.id}-${current.updated_at}`} row={current} holdHours={holdHours} act={act} reload={async (m) => { setMsg(m); await load(); }} /> : <section className="bk-card">Wähle links eine Buchung.</section>}
      </div>
    </main>
  );
}

type DetailTab = "overview" | "schedule" | "payment" | "customer" | "place" | "closing";
const DETAIL_TABS: Array<[DetailTab, string]> = [["overview", "Überblick"], ["schedule", "Ablauf"], ["payment", "Zahlung"], ["customer", "Kunde"], ["place", "Ort"], ["closing", "Abschluss"]];

function Detail({ row, holdHours, act, reload }: { row: Row; holdHours: number; act: (action: string, extra?: Record<string, unknown>) => Promise<void>; reload: (msg: string) => Promise<void> }) {
  const [view, setView] = useState<DetailTab>(() => {
    try {
      return (sessionStorage.getItem("hod-booking-tab") as DetailTab) || "overview";
    } catch {
      return "overview";
    }
  });
  const choose = (t: DetailTab) => {
    setView(t);
    try {
      sessionStorage.setItem("hod-booking-tab", t);
    } catch {
      /* egal */
    }
  };
  const [deposit, setDeposit] = useState(euroInput(row.deposit_cents));
  const [depositMethod, setDepositMethod] = useState(row.deposit_method || "");
  const [depositDate, setDepositDate] = useState(row.deposit_paid_at || berlinDateKey(new Date()));
  const [reason, setReason] = useState<ExemptionReason>("regular_customer");
  const remaining = Math.max(0, (row.price_cents || 0) - (row.deposit_status === "paid" ? row.deposit_cents : 0));
  const [rest, setRest] = useState(euroInput(row.rest_paid_cents || remaining));
  const [restMethod, setRestMethod] = useState(row.rest_method || "Bar");
  const [restDate, setRestDate] = useState(row.rest_paid_at || berlinDateKey(new Date()));
  const [note, setNote] = useState(row.dom_note || "");
  const hold = holdRemaining(row.hold_until);
  const depositCents = toCents(deposit);
  const intake = Object.entries(row.intake || {}).filter(([, v]) => v);
  const active = ["requested", "waiting_deposit", "confirmed", "booked"].includes(row.status);

  return (
    <section className="bk-card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <span className="bk-eyebrow">{formatDateLong(row.event_date).toUpperCase()}</span>
          <h2 style={{ font: "30px Georgia,serif", margin: "6px 0" }}>{hm(row.starts_at)} – {hm(row.ends_at)} Uhr</h2>
          <p style={{ margin: 0, color: "#aaa1ae" }}>
            {row.requester_name} · {row.session_type === "duo" ? `Duo${row.duo_partner ? ` mit ${row.duo_partner}` : ""}` : "Single"} · {row.duration_minutes ?? "?"} Min. · {row.studio_name}
          </p>
          {row.rest_time_minutes > 0 && <p style={{ margin: "6px 0 0", color: "#d6b56a" }}>Liegezeit: {row.rest_time_minutes} Minuten · {row.rest_time_kind}</p>}
          {row.session_plan?.length ? <p style={{ margin: "6px 0 0", color: "#aaa1ae", fontSize: 13 }}>Ablauf: {row.session_plan.map((p) => `${minutesToHm(p.start)}–${minutesToHm(p.end)} ${phaseDisplay(p)}`).join(" | ")}</p> : null}
          {row.source === "manual" && <p style={{ margin: "6px 0 0", color: "#aaa1ae", fontSize: 13 }}>Externer Termin{row.guest_email ? ` · ${row.guest_email}` : ""}{row.guest_contact ? ` · ${row.guest_contact}` : ""}</p>}
        </div>
        <em className={`bk-status ${row.status}`} style={{ alignSelf: "flex-start" }}>{STATUS_LABELS[row.status] ?? row.status}</em>
      </div>

      <nav className="bk-tabs">
        {DETAIL_TABS.map(([key, label]) => (
          <button key={key} type="button" className={view === key ? "active" : ""} onClick={() => choose(key)}>{label}</button>
        ))}
      </nav>

      {view === "overview" && (
        <>
          <div className="bk-summary">
            <div><span>Session</span><b>{eur(row.session_price_cents)}</b></div>
            {row.rest_time_price_cents > 0 && <div><span>Liegezeit</span><b>{eur(row.rest_time_price_cents)}</b></div>}
            {row.latex_cents > 0 && <div><span>+ Latex</span><b>{eur(row.latex_cents)}</b></div>}
            <div className="total"><span>Gesamt</span><b>{eur(row.price_cents)}</b></div>
            <div>
              <span>Anzahlung</span>
              <b>
                {row.deposit_status === "exempt"
                  ? `keine – ${EXEMPTION_LABELS[row.deposit_exemption_reason as ExemptionReason] ?? ""}`
                  : row.deposit_status === "none"
                    ? "keine"
                    : `${eur(row.deposit_cents)} ${row.deposit_status === "paid" ? `✓ erhalten${row.deposit_paid_at ? ` am ${row.deposit_paid_at.split("-").reverse().join(".")}` : ""}${row.deposit_method ? ` per ${row.deposit_method}` : ""}` : "offen"}`}
              </b>
            </div>
            <div>
              <span>Restzahlung vor Ort</span>
              <b>{row.rest_paid_cents > 0 ? `${eur(row.rest_paid_cents)} ✓${row.rest_method ? ` ${row.rest_method}` : ""}` : `${eur(remaining)} offen`}</b>
            </div>
            {row.fully_paid && <small>Vollständig bezahlt.</small>}
            {row.status === "waiting_deposit" && (
              <small>{hold ? `Reserviert – blockiert den Kalender noch ${hold}.` : row.hold_until ? "Reservierung abgelaufen – der Termin blockiert den Kalender nicht mehr." : "Anzahlung fehlt noch – der Termin blockiert den Kalender erst, wenn die Anzahlung eingetragen ist."}</small>
            )}
          </div>
          {(row.status === "requested" || row.status === "waiting_deposit") && (
            <div className="bk-details" style={{ padding: 12 }}>
              <span className="bk-eyebrow">ENTSCHEIDEN</span>
              <div className="bk-grid" style={{ marginTop: 10 }}>
                <label>Anzahlung in €<input value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" /></label>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                <button type="button" className="bk-primary" onClick={() => void act("confirm", { p_deposit_cents: depositCents })}>Bestätigen</button>
                <button type="button" className="bk-primary" style={{ background: "#6c6572", color: "#fff" }} onClick={() => void act("reserve", { p_deposit_cents: depositCents })}>
                  Reservieren ({holdHours} Std.)
                </button>
                <button type="button" className="bk-primary" style={{ background: "transparent", color: "#d6b56a", border: "1px solid #d6b56a" }} onClick={() => void act("await_deposit", { p_deposit_cents: depositCents })}>
                  Anzahlung fehlt noch
                </button>
                {row.status === "requested" && (
                  <button type="button" className="bk-primary" style={{ background: "transparent", color: "#f08a9b", border: "1px solid #f08a9b" }} onClick={() => void act("decline")}>Ablehnen</button>
                )}
                {row.status === "waiting_deposit" && (
                  <button type="button" className="bk-primary" style={{ background: "transparent", color: "#f08a9b", border: "1px solid #f08a9b" }} onClick={() => void act("cancel")}>Stornieren</button>
                )}
              </div>
              <p className="bk-hint">Reservieren blockiert den Termin für {holdHours} Stunden. „Anzahlung fehlt noch“ blockiert erst, wenn die Anzahlung eingetragen ist.</p>
            </div>
          )}
          {(row.status === "declined" || row.status === "cancelled") && (
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="bk-primary" onClick={() => void act("reopen")}>Wieder öffnen</button>
            </div>
          )}
        </>
      )}

      {view === "schedule" && (
        <>
          {row.session_type === "duo" && !["declined", "cancelled"].includes(row.status) && <DuoReplyLink bookingId={row.id} partner={row.duo_partner} />}
          {active && row.starts_at ? (
            <PlanEditor plan={row.session_plan} startsAt={row.starts_at} durationMinutes={row.duration_minutes ?? 60} restMinutes={row.rest_time_minutes} restKind={row.rest_time_kind} act={act} />
          ) : (
            <p className="bk-hint">Der Ablauf lässt sich nur bei offenen und bestätigten Terminen bearbeiten.</p>
          )}
          {active && row.starts_at && (
            <Reschedule bookingId={row.id} eventDate={row.event_date} startsAt={row.starts_at} durationMinutes={row.duration_minutes ?? 60} onDone={reload} />
          )}
        </>
      )}

      {view === "payment" && (
        <>
          <div className="bk-summary">
            <div><span>Session</span><b>{eur(row.session_price_cents)}</b></div>
            {row.rest_time_price_cents > 0 && <div><span>Liegezeit</span><b>{eur(row.rest_time_price_cents)}</b></div>}
            {row.latex_cents > 0 && <div><span>+ Latex</span><b>{eur(row.latex_cents)}</b></div>}
            <div className="total"><span>Gesamt</span><b>{eur(row.price_cents)}</b></div>
            <div>
              <span>Anzahlung</span>
              <b>
                {row.deposit_status === "exempt"
                  ? `keine – ${EXEMPTION_LABELS[row.deposit_exemption_reason as ExemptionReason] ?? ""}`
                  : row.deposit_status === "none"
                    ? "keine"
                    : `${eur(row.deposit_cents)} ${row.deposit_status === "paid" ? `✓ erhalten${row.deposit_paid_at ? ` am ${row.deposit_paid_at.split("-").reverse().join(".")}` : ""}${row.deposit_method ? ` per ${row.deposit_method}` : ""}` : "offen"}`}
              </b>
            </div>
            <div>
              <span>Restzahlung vor Ort</span>
              <b>{row.rest_paid_cents > 0 ? `${eur(row.rest_paid_cents)} ✓${row.rest_method ? ` ${row.rest_method}` : ""}` : `${eur(remaining)} offen`}</b>
            </div>
            {row.fully_paid && <small>Vollständig bezahlt.</small>}
            {row.status === "waiting_deposit" && (
              <small>{hold ? `Reserviert – blockiert den Kalender noch ${hold}.` : row.hold_until ? "Reservierung abgelaufen – der Termin blockiert den Kalender nicht mehr." : "Anzahlung fehlt noch – der Termin blockiert den Kalender erst, wenn die Anzahlung eingetragen ist."}</small>
            )}
          </div>
          {["requested", "waiting_deposit", "confirmed", "booked", "completed"].includes(row.status) && row.deposit_status !== "paid" && (
            <div className="bk-details" style={{ padding: 12 }}>
              <span className="bk-eyebrow">ANZAHLUNG</span>
              <div className="bk-grid" style={{ marginTop: 10 }}>
                <label>Betrag in €<input value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" /></label>
                <label>Zahlungsweg<input value={depositMethod} onChange={(e) => setDepositMethod(e.target.value)} placeholder="z. B. PayPal, Überweisung" /></label>
                <label>Erhalten am<input type="date" value={depositDate} onChange={(e) => setDepositDate(e.target.value)} /></label>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12, alignItems: "flex-end" }}>
                <button type="button" className="bk-primary" onClick={() => void act("deposit_paid", { p_deposit_cents: depositCents, p_method: depositMethod, p_paid_at: depositDate })}>
                  Anzahlung erhalten
                </button>
                <label style={{ minWidth: 200 }}>
                  Keine Anzahlung, weil …
                  <select value={reason} onChange={(e) => setReason(e.target.value as ExemptionReason)}>
                    {Object.entries(EXEMPTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <button type="button" className="bk-primary" style={{ background: "transparent", color: "#d6b56a", border: "1px solid #d6b56a" }} onClick={() => void act("deposit_exempt", { p_reason: reason })}>
                  Ohne Anzahlung
                </button>
              </div>
            </div>
          )}
          {["confirmed", "booked", "completed"].includes(row.status) && (
            <div className="bk-details" style={{ padding: 12 }}>
              <span className="bk-eyebrow">RESTZAHLUNG VOR ORT</span>
              <div className="bk-grid" style={{ marginTop: 10 }}>
                <label>Betrag in €<input value={rest} onChange={(e) => setRest(e.target.value)} inputMode="decimal" /></label>
                <label>Zahlungsweg<input value={restMethod} onChange={(e) => setRestMethod(e.target.value)} /></label>
                <label>Erhalten am<input type="date" value={restDate} onChange={(e) => setRestDate(e.target.value)} /></label>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                <button type="button" className="bk-primary" onClick={() => void act("rest_paid", { p_amount_cents: toCents(rest), p_method: restMethod, p_paid_at: restDate })}>Restzahlung speichern</button>
                {row.status !== "completed" && <button type="button" className="bk-primary" style={{ background: "transparent", color: "#d6b56a", border: "1px solid #d6b56a" }} onClick={() => void act("complete")}>Abschließen</button>}
                {row.status !== "completed" && <button type="button" className="bk-primary" style={{ background: "transparent", color: "#f08a9b", border: "1px solid #f08a9b" }} onClick={() => void act("cancel")}>Stornieren</button>}
              </div>
            </div>
          )}
          <LatexSurcharge cents={row.latex_cents} act={act} />
          <PrepAdmin bookingId={row.id} eventDate={row.event_date} reload={reload} />
        </>
      )}

      {view === "customer" && (
        <>
          {(row.note || intake.length > 0) && (
            <div className="bk-details" style={{ padding: 12 }}>
              <span className="bk-eyebrow">ANGABEN DES GASTES</span>
              <dl style={{ display: "grid", gap: 8, margin: "10px 0 0" }}>
                {intake.map(([k, v]) => (
                  <div key={k}><dt style={{ color: "#aaa1ae", fontSize: 12 }}>{INTAKE_LABELS[k] ?? k}</dt><dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{v}</dd></div>
                ))}
                {row.note && <div><dt style={{ color: "#aaa1ae", fontSize: 12 }}>Weitere Nachricht</dt><dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{row.note}</dd></div>}
              </dl>
            </div>
          )}
          <Link href={`/kalender/kunden?key=${encodeURIComponent(customerKeyOf(row.requester_id, row.guest_email, row.requester_name))}`} style={{ color: "#d6b56a" }}>Kundenkarte öffnen (Safeword, Gesundheit, Notizen) →</Link>
          <CustomerHistory bookingId={row.id} requesterId={row.requester_id} />
          <label>
            Interne Notiz (nur du siehst das)
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div>
            <button type="button" className="bk-primary" onClick={() => void act("note", { p_note: note })}>Notiz speichern</button>
          </div>
        </>
      )}

      {view === "place" && <LocationEditor location={row.private_location} studioName={row.studio_name} act={act} />}

      {view === "closing" && ["confirmed", "booked", "completed"].includes(row.status) && <FollowupTask bookingId={row.id} reload={reload} />}
      {view === "closing" && (
        ["confirmed", "booked", "completed"].includes(row.status) ? (
          <SessionClosure
            report={row.session_report}
            remainingCents={remaining}
            restPaidCents={row.rest_paid_cents}
            restMethod={row.rest_method}
            duoPartner={row.duo_partner}
            completed={row.status === "completed"}
            act={act}
          />
        ) : (
          <p className="bk-hint">Abschließen geht, sobald der Termin bestätigt ist.</p>
        )
      )}
    </section>
  );
}
