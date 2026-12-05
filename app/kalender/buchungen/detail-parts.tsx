"use client";

import { FormEvent, useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { berlinDateKey, eur, EXEMPTION_LABELS, ExemptionReason, formatDateLong, hm } from "../../../lib/booking/pricing";
import { formatTaskDate, PREP_PACKAGES, prepDates } from "../../../lib/booking/extras";
import {
  defaultDrafts,
  draftsToPlan,
  isFreePhase,
  minutesToHm,
  phaseDisplay,
  PLAN_KIND_LABELS,
  PlanDraft,
  PlanKind,
  PlanPhase,
  planToDrafts,
} from "../../../lib/booking/session-plan";

type Act = (action: string, extra?: Record<string, unknown>) => Promise<void>;
const toCents = (value: string) => Math.round(Number(value.replace(",", ".") || 0) * 100);
const ghost = { background: "transparent", color: "#d6b56a", border: "1px solid #d6b56a" } as const;

/* ------------------------------------------------------------------ Ablauf */
export function PlanEditor({
  plan,
  startsAt,
  durationMinutes,
  restMinutes,
  restKind,
  act,
}: {
  plan: PlanPhase[] | null;
  startsAt: string;
  durationMinutes: number;
  restMinutes: number;
  restKind: string | null;
  act: Act;
}) {
  const [drafts, setDrafts] = useState<PlanDraft[]>(() => (plan?.length ? planToDrafts(plan) : defaultDrafts(startsAt, durationMinutes, restMinutes, restKind)));
  const [error, setError] = useState("");
  const set = (i: number, patch: Partial<PlanDraft>) => setDrafts((list) => list.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const add = () =>
    setDrafts((list) => {
      const last = list[list.length - 1];
      const from = last ? last.to : startsAt.slice(0, 5);
      return [...list, { kind: "session", from, to: from, supervised: false, colleague: "" }];
    });

  async function save() {
    const result = draftsToPlan(drafts);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError("");
    await act("set_plan", { p_data: result.plan });
  }

  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">ABLAUF MIT GENAUEN ZEITEN</span>
      <p className="bk-hint">
        Unbeaufsichtigte Liegezeit, „Kollegin übernimmt“ und Pausen bleiben im Kalender für andere buchbar. Session, Duo-Session und beaufsichtigte Liegezeit blockieren.
      </p>
      {plan?.length ? (
        <ul style={{ margin: "10px 0", paddingLeft: 18 }}>
          {plan.map((p, i) => (
            <li key={i} style={{ color: isFreePhase(p) ? "#aaa1ae" : undefined }}>
              {minutesToHm(p.start)}–{minutesToHm(p.end)} {phaseDisplay(p)}{isFreePhase(p) ? " (frei buchbar)" : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="bk-hint">Noch kein Ablauf gespeichert. Ohne Ablauf blockiert der ganze Termin.</p>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
        {drafts.map((d, i) => (
          <div key={i} className="bk-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))", alignItems: "end" }}>
            <label>Von<input value={d.from} onChange={(e) => set(i, { from: e.target.value })} placeholder="14:00" /></label>
            <label>Bis<input value={d.to} onChange={(e) => set(i, { to: e.target.value })} placeholder="15:00" /></label>
            <label>
              Was
              <select value={d.kind} onChange={(e) => set(i, { kind: e.target.value as PlanKind })}>
                {(Object.keys(PLAN_KIND_LABELS) as PlanKind[]).map((k) => <option key={k} value={k}>{PLAN_KIND_LABELS[k]}</option>)}
              </select>
            </label>
            {d.kind === "liegezeit" && (
              <label>
                Art
                <select value={d.supervised ? "1" : "0"} onChange={(e) => set(i, { supervised: e.target.value === "1" })}>
                  <option value="0">unbeaufsichtigt</option>
                  <option value="1">beaufsichtigt</option>
                </select>
              </label>
            )}
            {(d.kind === "kollegin" || d.kind === "duo") && (
              <label>Kollegin<input value={d.colleague} onChange={(e) => set(i, { colleague: e.target.value })} placeholder="Name (optional)" /></label>
            )}
            <button type="button" className="bk-status" style={{ cursor: "pointer" }} onClick={() => setDrafts((list) => list.filter((_, j) => j !== i))}>Entfernen</button>
          </div>
        ))}
      </div>
      {error && <p className="bk-error" style={{ marginTop: 8 }}>{error}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <button type="button" className="bk-primary" style={ghost} onClick={add}>+ Abschnitt</button>
        <button type="button" className="bk-primary" onClick={() => void save()} disabled={!drafts.length}>Ablauf speichern</button>
        {plan?.length ? <button type="button" className="bk-primary" style={ghost} onClick={() => void act("set_plan", { p_data: null })}>Ablauf entfernen</button> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Umplanen */
type OwnWindow = { id: string; event_date: string; starts_at: string; ends_at: string; studio_name: string };

export function Reschedule({ bookingId, eventDate, startsAt, durationMinutes, onDone }: { bookingId: string; eventDate: string; startsAt: string; durationMinutes: number; onDone: (msg: string) => Promise<void> }) {
  const [windows, setWindows] = useState<OwnWindow[]>([]);
  const [windowId, setWindowId] = useState("");
  const [date, setDate] = useState(eventDate);
  const [start, setStart] = useState(hm(startsAt));
  const [duration, setDuration] = useState(String(durationMinutes));
  const [error, setError] = useState("");
  useEffect(() => {
    void (async () => {
      const { data } = await createClient().rpc("get_my_studio_windows_v2");
      setWindows(((data || []) as OwnWindow[]).filter((w) => w.event_date >= berlinDateKey(new Date())));
    })();
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const { error: rpcError } = await createClient().rpc("creator_reschedule_booking", {
      p_booking_id: bookingId,
      p_date: date,
      p_start: start,
      p_duration_minutes: Number(duration),
      p_studio_day_id: windowId || null,
    });
    if (rpcError) setError(rpcError.message);
    else await onDone("Termin verschoben. Der Gast wird benachrichtigt.");
  }
  return (
    <form className="bk-details" style={{ padding: 12 }} onSubmit={submit}>
      <span className="bk-eyebrow">UMPLANEN</span>
      <div className="bk-grid" style={{ marginTop: 10 }}>
        <label>
          Zeitfenster
          <select value={windowId} onChange={(e) => {
            setWindowId(e.target.value);
            const w = windows.find((x) => x.id === e.target.value);
            if (w) {
              setDate(w.event_date);
              setStart(hm(w.starts_at));
            }
          }}>
            <option value="">Ohne Zeitfenster (externer Termin)</option>
            {windows.map((w) => <option key={w.id} value={w.id}>{w.event_date.split("-").reverse().join(".")} · {hm(w.starts_at)}–{hm(w.ends_at)} · {w.studio_name}</option>)}
          </select>
        </label>
        <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={Boolean(windowId)} required /></label>
        <label>Beginn<input type="time" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
        <label>Dauer (Min.)<input type="number" min={15} max={1440} step={15} value={duration} onChange={(e) => setDuration(e.target.value)} required /></label>
      </div>
      {error && <p className="bk-error" style={{ marginTop: 8 }}>{error}</p>}
      <p className="bk-hint">Beim Verschieben wird ein gespeicherter Ablauf entfernt, weil er zur alten Uhrzeit gehört.</p>
      <button className="bk-primary" style={{ marginTop: 10 }}>Termin verschieben</button>
    </form>
  );
}

/* ------------------------------------------------------------------ Latex */
export function LatexSurcharge({ cents, act }: { cents: number; act: Act }) {
  const [value, setValue] = useState(cents ? (cents / 100).toFixed(2).replace(".", ",") : "");
  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">LATEX-AUFPREIS</span>
      <p className="bk-hint">Wird zum Gesamtpreis addiert und mit der Restzahlung vor Ort bezahlt.</p>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", marginTop: 8 }}>
        <label style={{ minWidth: 160 }}>Betrag in €<input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="0" /></label>
        <button type="button" className="bk-primary" onClick={() => void act("set_latex", { p_amount_cents: toCents(value) })}>Speichern</button>
        {cents > 0 && <span className="bk-hint" style={{ margin: 0 }}>Aktuell: + Latex {eur(cents)}</span>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Ort */
export function LocationEditor({ location, studioName, act }: { location: { name?: string; address?: string; notes?: string } | null; studioName: string; act: Act }) {
  const [mode, setMode] = useState<"studio" | "private">(location ? "private" : "studio");
  const [name, setName] = useState(location?.name ?? "");
  const [address, setAddress] = useState(location?.address ?? "");
  const [notes, setNotes] = useState(location?.notes ?? "");
  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">TERMINORT</span>
      <div style={{ display: "flex", gap: 16, margin: "10px 0" }}>
        <label className="bk-check"><input type="radio" checked={mode === "studio"} onChange={() => setMode("studio")} /> Studio ({studioName})</label>
        <label className="bk-check"><input type="radio" checked={mode === "private"} onChange={() => setMode("private")} /> Privater Terminort</label>
      </div>
      {mode === "private" && (
        <div className="bk-grid">
          <label>Name (z. B. Hotel)<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
          <label>Adresse<input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} /></label>
          <label>Hinweise<input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="z. B. Zimmernummer kommt per Nachricht" /></label>
        </div>
      )}
      <p className="bk-hint">Der Gast sieht den Ort erst, wenn der Termin bestätigt ist.</p>
      <button type="button" className="bk-primary" style={{ marginTop: 8 }} onClick={() => void act("set_location", { p_data: mode === "private" ? { name, address, notes } : null })}>Ort speichern</button>
    </div>
  );
}

/* ------------------------------------------------------------------ Kunde */
type HistoryRow = { id: string; event_date: string | null; starts_at: string | null; status: string; session_type: string; duration_minutes: number | null; price_cents: number | null; session_report: Record<string, string> | null; dom_note: string | null };
export const REPORT_FIELDS: Array<[string, string, number]> = [
  ["room", "Raum", 200],
  ["colleague", "Kollegin (Duo-Session)", 200],
  ["activities", "Ablauf", 6000],
  ["liked", "Was kam gut an?", 3000],
  ["disliked", "Grenzen / Abneigungen", 3000],
  ["next_time", "Nächstes Mal", 3000],
  ["gifts", "Geschenke", 3000],
  ["notes", "Weitere Notizen", 6000],
];

export function CustomerHistory({ bookingId, requesterId }: { bookingId: string; requesterId: string | null }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void (async () => {
      const { data, error: rpcError } = await createClient().rpc("get_booking_customer_history", { p_booking_id: bookingId });
      if (rpcError) setError(rpcError.message);
      setRows((data || []) as HistoryRow[]);
    })();
  }, [bookingId]);
  const done = (rows ?? []).filter((r) => r.status === "completed");
  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">KUNDEN-INFO · FRÜHERE TERMINE</span>
      {requesterId && <p className="bk-hint"><a href={`/sub-akte/${requesterId}`} style={{ color: "#d6b56a" }}>Akte öffnen</a></p>}
      {error && <p className="bk-error">{error}</p>}
      {rows === null ? (
        <p className="bk-hint">Wird geladen …</p>
      ) : rows.length === 0 ? (
        <p className="bk-hint">Noch keine anderen Termine mit diesem Gast.</p>
      ) : (
        <>
          <p className="bk-hint">{rows.length} weitere Termine, davon {done.length} abgeschlossen.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
            {rows.map((r) => (
              <details key={r.id} className="bk-summary">
                <summary style={{ cursor: "pointer" }}>
                  {r.event_date ? formatDateLong(r.event_date) : "?"}{r.starts_at ? ` · ${hm(r.starts_at)}` : ""} · {r.session_type === "duo" ? "Duo" : "Single"}{r.duration_minutes ? ` · ${r.duration_minutes} Min.` : ""} · {eur(r.price_cents)} · {r.status}
                </summary>
                {r.session_report ? (
                  REPORT_FIELDS.filter(([k]) => r.session_report?.[k]).map(([k, label]) => (
                    <small key={k}><b>{label}:</b> {r.session_report?.[k]}</small>
                  ))
                ) : (
                  <small>Keine Dokumentation.</small>
                )}
                {r.dom_note && <small><b>Notiz:</b> {r.dom_note}</small>}
              </details>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Session abschließen */
export function SessionClosure({
  report,
  remainingCents,
  restPaidCents,
  restMethod,
  duoPartner,
  completed,
  act,
}: {
  report: Record<string, string> | null;
  remainingCents: number;
  restPaidCents: number;
  restMethod: string | null;
  duoPartner: string | null;
  completed: boolean;
  act: Act;
}) {
  const [rest, setRest] = useState(((restPaidCents || remainingCents) / 100).toFixed(2).replace(".", ","));
  const [method, setMethod] = useState(restMethod || "Bar");
  const [date, setDate] = useState(berlinDateKey(new Date()));
  const [fields, setFields] = useState<Record<string, string>>(() => ({ colleague: duoPartner ?? "", ...(report ?? {}) }));
  const [restSaved, setRestSaved] = useState(restPaidCents > 0);
  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">SESSION ABSCHLIESSEN</span>
      {completed && report ? (
        <div className="bk-summary" style={{ marginTop: 10 }}>
          <small>✓ Session abgeschlossen und dokumentiert.</small>
          {REPORT_FIELDS.filter(([k]) => report[k]).map(([k, label]) => <small key={k}><b>{label}:</b> {report[k]}</small>)}
        </div>
      ) : (
        <>
          <p className="bk-hint">1. Restzahlung eintragen, 2. Session dokumentieren. Die Dokumentation siehst du beim nächsten Termin dieses Gastes unter „Kunde“.</p>
          <div className="bk-grid" style={{ marginTop: 10 }}>
            <label>Restzahlung in €<input value={rest} onChange={(e) => { setRest(e.target.value); setRestSaved(false); }} inputMode="decimal" /></label>
            <label>
              Zahlungsart
              <select value={method} onChange={(e) => { setMethod(e.target.value); setRestSaved(false); }}>
                {["Bar", "Überweisung", "PayPal", "EC-Karte", "Sonstige"].map((m) => <option key={m}>{m}</option>)}
              </select>
            </label>
            <label>Bezahlt am<input type="date" value={date} onChange={(e) => { setDate(e.target.value); setRestSaved(false); }} /></label>
          </div>
          <button type="button" className="bk-primary" style={{ marginTop: 10, ...(restSaved ? ghost : {}) }} onClick={async () => { await act("rest_paid", { p_amount_cents: toCents(rest), p_method: method, p_paid_at: date }); setRestSaved(true); }}>
            {restSaved ? "✓ Restzahlung gespeichert" : "1. Restzahlung speichern"}
          </button>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
            {REPORT_FIELDS.map(([key, label, max]) => (
              <label key={key}>
                {label}
                <textarea rows={key === "activities" ? 4 : 2} maxLength={max} value={fields[key] ?? ""} onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))} />
              </label>
            ))}
          </div>
          <button type="button" className="bk-primary" style={{ marginTop: 10 }} disabled={!fields.activities?.trim()} onClick={() => void act("report", { p_data: fields })}>
            2. Dokumentation speichern und abschließen
          </button>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Externer Termin */
export function ManualBookingForm({ onDone }: { onDone: (msg: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    date: berlinDateKey(new Date()), start: "18:00", duration: "120", session_type: "single", guest_name: "", guest_email: "", guest_contact: "",
    total: "", latex: "", deposit: "", deposit_method: "", deposit_paid_at: "", exemption: "" as "" | ExemptionReason,
    rest_time_minutes: "0", rest_time_kind: "unbeaufsichtigt", location_name: "", location_address: "", preferences: "", taboos: "", health: "", source: "", note: "",
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaving(true);
    const { error: rpcError } = await createClient().rpc("creator_create_manual_booking", {
      p: {
        date: f.date, start: f.start, duration_minutes: Number(f.duration), session_type: f.session_type,
        guest_name: f.guest_name, guest_email: f.guest_email, guest_contact: f.guest_contact,
        total_cents: toCents(f.total), latex_cents: toCents(f.latex), deposit_cents: toCents(f.deposit),
        deposit_method: f.deposit_method, deposit_paid_at: f.deposit_paid_at || null, deposit_exemption_reason: f.exemption || null,
        rest_time_minutes: Number(f.rest_time_minutes), rest_time_kind: f.rest_time_kind,
        location_name: f.location_name, location_address: f.location_address,
        preferences: f.preferences, taboos: f.taboos, health: f.health, source: f.source, note: f.note,
      },
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    set({ guest_name: "", guest_email: "", guest_contact: "", total: "", latex: "", deposit: "", deposit_method: "", deposit_paid_at: "", exemption: "", preferences: "", taboos: "", health: "", note: "" });
    setOpen(false);
    await onDone("Externer Termin eingetragen. Er blockiert die Zeit in deinem Kalender.");
  }
  if (!open) {
    return <button type="button" className="bk-primary" style={ghost} onClick={() => setOpen(true)}>+ Externen Termin eintragen</button>;
  }
  return (
    <form className="bk-card" onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span className="bk-eyebrow">EXTERNEN TERMIN EINTRAGEN</span>
      <p className="bk-hint" style={{ margin: 0 }}>Für Gäste ohne Konto oder Termine, die nicht über die Plattform kamen. Die Zeit ist danach im Kalender belegt.</p>
      <div className="bk-grid">
        <label>Datum<input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required /></label>
        <label>Beginn<input type="time" value={f.start} onChange={(e) => set({ start: e.target.value })} required /></label>
        <label>Dauer (Min.)<input type="number" min={15} max={1440} step={15} value={f.duration} onChange={(e) => set({ duration: e.target.value })} required /></label>
        <label>Session-Art<select value={f.session_type} onChange={(e) => set({ session_type: e.target.value })}><option value="single">Single</option><option value="duo">Duo</option></select></label>
        <label>Name des Gastes<input value={f.guest_name} onChange={(e) => set({ guest_name: e.target.value })} required maxLength={120} /></label>
        <label>E-Mail (optional)<input type="email" value={f.guest_email} onChange={(e) => set({ guest_email: e.target.value })} /></label>
        <label>Kontakt (optional)<input value={f.guest_contact} onChange={(e) => set({ guest_contact: e.target.value })} placeholder="Telefon, Telegram …" /></label>
        <label>Woher (optional)<input value={f.source} onChange={(e) => set({ source: e.target.value })} placeholder="z. B. Empfehlung" /></label>
      </div>
      <div className="bk-grid">
        <label>Gesamtpreis in €<input value={f.total} onChange={(e) => set({ total: e.target.value })} inputMode="decimal" /></label>
        <label>Latex-Aufpreis in €<input value={f.latex} onChange={(e) => set({ latex: e.target.value })} inputMode="decimal" placeholder="0" /></label>
        <label>Anzahlung in €<input value={f.deposit} onChange={(e) => set({ deposit: e.target.value })} inputMode="decimal" placeholder="0" /></label>
        <label>Anzahlung per<input value={f.deposit_method} onChange={(e) => set({ deposit_method: e.target.value })} placeholder="PayPal, Überweisung …" /></label>
        <label>Anzahlung erhalten am<input type="date" value={f.deposit_paid_at} onChange={(e) => set({ deposit_paid_at: e.target.value })} /></label>
        <label>
          Oder keine Anzahlung, weil …
          <select value={f.exemption} onChange={(e) => set({ exemption: e.target.value as "" | ExemptionReason })}>
            <option value="">–</option>
            {Object.entries(EXEMPTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Liegezeit (Min.)<input type="number" min={0} step={15} value={f.rest_time_minutes} onChange={(e) => set({ rest_time_minutes: e.target.value })} /></label>
        {Number(f.rest_time_minutes) > 0 && (
          <label>Liegezeit-Art<select value={f.rest_time_kind} onChange={(e) => set({ rest_time_kind: e.target.value })}><option value="unbeaufsichtigt">unbeaufsichtigt</option><option value="beaufsichtigt">beaufsichtigt</option></select></label>
        )}
      </div>
      <div className="bk-grid">
        <label>Ort (optional)<input value={f.location_name} onChange={(e) => set({ location_name: e.target.value })} placeholder="Leer = dein Studio" /></label>
        <label>Adresse (optional)<input value={f.location_address} onChange={(e) => set({ location_address: e.target.value })} /></label>
        <label>Vorlieben<input value={f.preferences} onChange={(e) => set({ preferences: e.target.value })} /></label>
        <label>Tabus<input value={f.taboos} onChange={(e) => set({ taboos: e.target.value })} /></label>
        <label>Gesundheit<input value={f.health} onChange={(e) => set({ health: e.target.value })} /></label>
      </div>
      <label>Interne Notiz<textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></label>
      {error && <p className="bk-error">{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="bk-primary" disabled={saving}>{saving ? "Speichert …" : "Termin eintragen"}</button>
        <button type="button" className="bk-primary" style={ghost} onClick={() => setOpen(false)}>Abbrechen</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ Vorbereitung */
const PREP_STATUS_LABEL: Record<string, string> = { requested: "Angefragt – starten, sobald bezahlt", active: "Läuft", done: "Abgeschlossen" };

/** Vorbereitung (Zusatz-Paket) an der Buchung: nach Zahlung starten, Paket/Preis ändern, entfernen. */
export function PrepAdmin({ bookingId, eventDate, reload }: { bookingId: string; eventDate: string; reload: (msg: string) => Promise<void> }) {
  const [info, setInfo] = useState<{ prep_package: string | null; prep_cents: number; prep_status: string | null; prep_from: string | null } | null>(null);
  const [pkg, setPkg] = useState("Basis");
  const [price, setPrice] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    void createClient()
      .from("slot_bookings")
      .select("prep_package,prep_cents,prep_status,prep_from")
      .eq("id", bookingId)
      .maybeSingle()
      .then(({ data }) => {
        setInfo(data as typeof info);
        if (data?.prep_package) {
          setPkg(data.prep_package);
          setPrice(((data.prep_cents || 0) / 100).toFixed(2).replace(".", ","));
        }
      });
  }, [bookingId]);
  async function run(action: string, extra: Record<string, unknown> = {}, msg = "Gespeichert.") {
    setErr("");
    const { error } = await createClient().rpc("creator_set_preparation", { p_booking_id: bookingId, p_action: action, ...extra });
    if (error) return setErr(error.message);
    await reload(msg);
  }
  if (!info) return null;
  const dates = info.prep_package ? prepDates(info.prep_package, info.prep_from ?? berlinDateKey(new Date()), eventDate) : [];
  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">VORBEREITUNG</span>
      {info.prep_package ? (
        <>
          <p className="bk-hint">
            Paket {info.prep_package} · {eur(info.prep_cents)} (im Gesamtpreis enthalten) · {PREP_STATUS_LABEL[info.prep_status ?? ""] ?? info.prep_status}
          </p>
          {dates.length > 0 && <p className="bk-hint">Nachrichten-Tage: {dates.map(formatTaskDate).join(", ")}</p>}
        </>
      ) : (
        <p className="bk-hint">Keine Vorbereitung gebucht. Du kannst sie hier eintragen, z. B. nach Absprache per Nachricht.</p>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", marginTop: 8 }}>
        <label>Paket
          <select value={pkg} onChange={(e) => setPkg(e.target.value)}>{PREP_PACKAGES.map((p) => <option key={p.key}>{p.key}</option>)}</select>
        </label>
        <label style={{ minWidth: 140 }}>Preis in € (leer = automatisch)<input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" /></label>
        <button type="button" className="bk-primary" onClick={() => void run("set", { p_package: pkg, p_cents: price.trim() ? toCents(price) : null })}>{info.prep_package ? "Ändern" : "Eintragen"}</button>
        {info.prep_package && info.prep_status === "requested" && <button type="button" className="bk-primary" onClick={() => void run("start", {}, "Vorbereitung gestartet.")}>Bezahlt – starten</button>}
        {info.prep_package && info.prep_status === "active" && <button type="button" className="bk-status" style={{ cursor: "pointer" }} onClick={() => void run("done", {}, "Vorbereitung abgeschlossen.")}>Abschließen</button>}
        {info.prep_package && <button type="button" className="bk-status" style={{ cursor: "pointer" }} onClick={() => void run("remove", {}, "Vorbereitung entfernt.")}>Entfernen</button>}
      </div>
      {err && <p className="bk-error">{err}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ Duo-Kollegin */
/** Antwort-Link für die Duo-Kollegin: per WhatsApp schicken, sie antwortet ohne Konto mit „Passt“ / „Passt nicht“. */
export function DuoReplyLink({ bookingId, partner }: { bookingId: string; partner: string | null }) {
  const [reply, setReply] = useState<{ duo_reply: string | null; duo_reply_note: string | null } | null>(null);
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    void createClient().from("slot_bookings").select("duo_reply,duo_reply_note").eq("id", bookingId).maybeSingle().then(({ data }) => setReply(data as typeof reply));
  }, [bookingId]);
  async function make() {
    setErr("");
    const { data, error } = await createClient().rpc("get_duo_reply_link", { p_booking_id: bookingId });
    if (error) return setErr(error.message);
    const url = `${window.location.origin}/duo/${data}`;
    setLink(url);
    try { await navigator.clipboard.writeText(url); } catch { /* manuell kopieren */ }
  }
  const text = encodeURIComponent(`Hallo${partner ? ` ${partner}` : ""}, hast du Zeit für eine Duo-Session? Hier kannst du direkt antworten: ${link}`);
  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">DUO-KOLLEGIN</span>
      {reply?.duo_reply ? (
        <p className="bk-note">{partner || "Kollegin"} sagt: {reply.duo_reply === "yes" ? "Passt" : "Passt nicht"}{reply.duo_reply_note ? ` · ${reply.duo_reply_note}` : ""}</p>
      ) : (
        <p className="bk-hint">Noch keine Antwort. Schick deiner Kollegin den Link, sie sieht nur Datum, Uhrzeit und Ort.</p>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="bk-primary" onClick={() => void make()}>{link ? "Link kopiert" : "Antwort-Link erstellen & kopieren"}</button>
        {link && <a className="bk-chip" href={`https://wa.me/?text=${text}`} target="_blank" rel="noreferrer">Per WhatsApp schicken</a>}
      </div>
      {link && <p className="bk-hint" style={{ wordBreak: "break-all" }}>{link}</p>}
      {err && <p className="bk-error">{err}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ Aufgabe nach der Session */
export function FollowupTask({ bookingId, reload }: { bookingId: string; reload: (msg: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    void createClient().from("slot_bookings").select("followup_task").eq("id", bookingId).maybeSingle().then(({ data }) => setText((data?.followup_task as string) ?? ""));
  }, [bookingId]);
  async function save() {
    setErr("");
    const { error } = await createClient().rpc("creator_set_followup", { p_booking_id: bookingId, p_text: text });
    if (error) return setErr(error.message);
    await reload("Aufgabe nach der Session gespeichert.");
  }
  return (
    <div className="bk-details" style={{ padding: 12 }}>
      <span className="bk-eyebrow">AUFGABE NACH DER SESSION</span>
      <p className="bk-hint">Geht 60 Minuten nach Ende automatisch an den Kunden (in der App und per E-Mail).</p>
      <textarea rows={3} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} style={{ width: "100%" }} />
      <button type="button" className="bk-primary" style={{ marginTop: 8 }} onClick={() => void save()}>Speichern</button>
      {err && <p className="bk-error">{err}</p>}
    </div>
  );
}
