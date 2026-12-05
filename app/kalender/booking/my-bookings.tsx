"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { BookingStatus, DepositStatus, eur, formatDateLong, hm, holdRemaining, STATUS_LABELS } from "../../../lib/booking/pricing";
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

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.rpc("get_my_studio_bookings");
      setRows((data || []) as MyBooking[]);
      setLoaded(true);
    })();
  }, []);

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
                {b.deposit_instructions ? <p>{b.deposit_instructions}</p> : <p>Die Domina schickt dir die Zahlungsdetails.</p>}
              </div>
            )}
            {b.deposit_status === "paid" && <p className="bk-note">Anzahlung von {eur(b.deposit_cents)} erhalten. Restzahlung vor Ort: {eur(Math.max(0, (b.price_cents || 0) - b.deposit_cents - b.rest_paid_cents))}</p>}
            {b.fully_paid && <p className="bk-note">Vollständig bezahlt.</p>}
          </article>
        );
      })}
    </section>
  );
}
