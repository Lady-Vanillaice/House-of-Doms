"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { BookingStatus, DepositStatus, eur, formatDateLong, hm, holdRemaining, STATUS_LABELS } from "../../../lib/booking/pricing";
import { berlinToday, CreatorExtras, daysBetween, normalizeExtras, PREP_MIN_DAYS, PREP_PACKAGES, prepMessagesLabel, prepPriceCents } from "../../../lib/booking/extras";
import { onlinePaymentEnabled, startOnlinePayment } from "../../../lib/payments/client";
import "./booking.css";

type MyBooking = {
  id: string;
  creator_name: string;
  event_date: string;
  starts_at: string;
  ends_at: string;
  studio_name: string;
  status: BookingStatus;
  session_type: "single" | "duo";
  duration_minutes: number | null;
  rest_time_minutes: number;
  rest_time_kind: string | null;
  price_cents: number | null;
  latex_cents?: number;
  deposit_cents: number;
  deposit_status: DepositStatus;
  hold_until: string | null;
  rest_paid_cents: number;
  fully_paid: boolean;
  deposit_instructions: string | null;
};

/** „Meine Buchungen“ für Subs/Kund:innen: Status, Anzahlung und Zahlungshinweise. */
export default function MyBookings() {
  const [rows, setRows] = useState<MyBooking[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [prep, setPrep] = useState<Record<string, PrepInfo>>({});
  const [extras, setExtras] = useState<Record<string, CreatorExtras>>({});
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const [online, setOnline] = useState(false);
  const [payMsg, setPayMsg] = useState<Record<string, string>>({});
  useEffect(() => { void onlinePaymentEnabled().then(setOnline); }, []);
  async function payDeposit(id: string) {
    setPayMsg((m) => ({ ...m, [id]: "Bezahlseite wird geöffnet …" }));
    const r = await startOnlinePayment("booking_deposit", id);
    if (r.status !== "redirect") setPayMsg((m) => ({ ...m, [id]: r.message || "Online-Zahlung ist gerade nicht verfügbar." }));
  }

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.rpc("get_my_studio_bookings");
      const list = (data || []) as MyBooking[];
      setRows(list);
      setLoaded(true);
      if (!list.length) return;
      // Vorbereitung (Zusatz-Paket) zu den eigenen Buchungen.
      const { data: info } = await supabase
        .from("slot_bookings")
        .select("id,creator_id,prep_package,prep_cents,prep_status")
        .in("id", list.map((b) => b.id));
      const map: Record<string, PrepInfo> = {};
      for (const row of (info || []) as PrepInfo[]) map[row.id] = row;
      setPrep(map);
      const creators = [...new Set(Object.values(map).map((r) => r.creator_id).filter(Boolean))];
      const ex: Record<string, CreatorExtras> = {};
      await Promise.all(creators.map(async (id) => {
        const { data: e } = await supabase.rpc("get_creator_extras", { p_creator_id: id });
        ex[id] = normalizeExtras((e || [])[0]);
      }));
      setExtras(ex);
    })();
  }, [tick]);

  if (!loaded || rows.length === 0) return null;

  return (
    <section className="bk-card bk-mine">
      <span className="bk-eyebrow">MEINE BUCHUNGEN</span>
      {rows.map((b) => {
        const remaining = b.status === "waiting_deposit" ? holdRemaining(b.hold_until) : null;
        const depositOpen = b.deposit_status === "open" && b.deposit_cents > 0 && ["waiting_deposit", "confirmed"].includes(b.status);
        return (
          <article key={b.id} className={`bk-mine-row ${b.status}`}>
            <div>
              <strong>{formatDateLong(b.event_date)} · {hm(b.starts_at)}–{hm(b.ends_at)} Uhr</strong>
              <span>
                {b.creator_name} · {b.session_type === "duo" ? "Duo" : "Single"}
                {b.duration_minutes ? ` · ${b.duration_minutes} Min.` : ""}
                {b.rest_time_minutes > 0 ? ` · Liegezeit ${b.rest_time_minutes} Min. (${b.rest_time_kind})` : ""}
              </span>
              <span>{b.studio_name}</span>
            </div>
            <div className="bk-mine-status">
              <em className={`bk-status ${b.status}`}>{STATUS_LABELS[b.status] ?? b.status}</em>
              {b.price_cents != null && <b>{eur(b.price_cents)}{b.latex_cents ? ` (inkl. Latex ${eur(b.latex_cents)})` : ""}</b>}
            </div>
            {b.status === "waiting_deposit" && (
              <p className="bk-note">
                {remaining
                  ? `Dein Termin ist noch ${remaining} reserviert. Bitte leiste in dieser Zeit die Anzahlung.`
                  : b.hold_until
                    ? "Die Reservierung ist abgelaufen. Der Termin ist erst nach Eingang der Anzahlung fest."
                    : "Sobald deine Anzahlung eingegangen ist, ist der Termin fest."}
              </p>
            )}
            {depositOpen && (
              <div className="bk-pay">
                <div><span>Anzahlung offen</span><b>{eur(b.deposit_cents)}</b></div>
                {online && <button type="button" className="bk-pay-online" onClick={() => void payDeposit(b.id)}>Jetzt online bezahlen (Karte)</button>}
                {payMsg[b.id] && <p>{payMsg[b.id]}</p>}
                {b.deposit_instructions ? <p>{online ? "Oder: " : ""}{b.deposit_instructions}</p> : !online && <p>Das Member of the House schickt dir die Zahlungsdetails.</p>}
              </div>
            )}
            {b.deposit_status === "paid" && <p className="bk-note">Anzahlung von {eur(b.deposit_cents)} erhalten. Restzahlung vor Ort: {eur(Math.max(0, (b.price_cents || 0) - b.deposit_cents - b.rest_paid_cents))}</p>}
            {b.fully_paid && <p className="bk-note">Vollständig bezahlt.</p>}
            <PrepBox booking={b} info={prep[b.id]} extras={prep[b.id] ? extras[prep[b.id].creator_id] : undefined} onChanged={reload} />
          </article>
        );
      })}
    </section>
  );
}

type PrepInfo = { id: string; creator_id: string; prep_package: string | null; prep_cents: number; prep_status: string | null };
const PREP_STATUS: Record<string, string> = { requested: "angefragt, startet nach der Zahlung", active: "läuft", done: "abgeschlossen" };

/** Vorbereitung anzeigen oder nachträglich dazubuchen (wie bei Lady Vanillaice „später anfragen“). */
function PrepBox({ booking, info, extras, onChanged }: { booking: MyBooking; info?: PrepInfo; extras?: CreatorExtras; onChanged: () => void }) {
  const [pkg, setPkg] = useState("Basis");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  if (!info) return null;
  if (info.prep_package) {
    return <p className="bk-note">Vorbereitung {info.prep_package} ({eur(info.prep_cents)}): {PREP_STATUS[info.prep_status ?? ""] ?? info.prep_status}</p>;
  }
  const days = daysBetween(berlinToday(), booking.event_date);
  if (!extras?.prep_enabled || days < PREP_MIN_DAYS || !["requested", "waiting_deposit", "confirmed"].includes(booking.status)) return null;
  const weekly = Number(extras.prep_prices[pkg as "Basis"] ?? 0);
  async function request() {
    setBusy(true);
    setMsg("");
    const { error } = await createClient().rpc("request_booking_preparation", { p_booking_id: booking.id, p_package: pkg });
    setBusy(false);
    if (error) return setMsg(error.message);
    onChanged();
  }
  return (
    <details className="bk-details">
      <summary>+ Vorbereitung bis zur Session dazubuchen</summary>
      <p>Bilder und Sprachnachrichten bis zu deinem Termin ({days} Tage). Startet nach der Zahlung.</p>
      <div className="bk-prep-options">
        {PREP_PACKAGES.filter((p) => Number(extras.prep_prices[p.key] ?? 0) > 0).map((p) => (
          <label key={p.key} className={pkg === p.key ? "active" : ""}>
            <input type="radio" checked={pkg === p.key} onChange={() => setPkg(p.key)} />
            <b>{p.key}</b> · {prepMessagesLabel(p.perWeek)} · <b>{eur(prepPriceCents(Number(extras.prep_prices[p.key]), days))}</b>
          </label>
        ))}
      </div>
      {msg && <p className="bk-error">{msg}</p>}
      <button type="button" className="bk-primary" disabled={busy || !weekly} onClick={() => void request()}>{busy ? "Wird gesendet …" : "Vorbereitung anfragen"}</button>
    </details>
  );
}
