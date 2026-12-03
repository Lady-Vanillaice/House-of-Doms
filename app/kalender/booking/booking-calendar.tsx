"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import {
  BookableWindow,
  BookingProfile,
  berlinDateKey,
  CalendarSpecial,
  DEFAULT_PROFILE,
  formatDateLong,
  formatSpecialCondition,
  hm,
  normalizePrices,
  SESSION_MODE_LABELS,
} from "../../../lib/booking/pricing";
import BookingPanel from "./booking-panel";
import WaitlistForm from "./waitlist-form";
import "./booking.css";

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Öffentlicher Buchungskalender. Mit creatorId: nur die Zeitfenster dieser Domina
 * (Buchungsseite /buchen/[slug]). Ohne creatorId: alle buchbaren Zeitfenster der eigenen Houses.
 */
export default function BookingCalendar({ creatorId, loginNext }: { creatorId?: string; loginNext: string }) {
  const [windows, setWindows] = useState<BookableWindow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, BookingProfile>>({});
  const [specials, setSpecials] = useState<CalendarSpecial[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState<string>("");
  const [open, setOpen] = useState<BookableWindow | null>(null);
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (auth.user) setUser({ name: String(auth.user.user_metadata?.display_name || ""), email: auth.user.email || "" });
    const { data, error } = await supabase.rpc("get_bookable_windows", { p_creator_id: creatorId ?? null });
    if (error) {
      setMessage(error.message);
      setLoading(false);
      return;
    }
    const list = (data || []) as BookableWindow[];
    setWindows(list);
    const creatorIds = Array.from(new Set([...(creatorId ? [creatorId] : []), ...list.map((w) => w.creator_id)]));
    const loaded: Record<string, BookingProfile> = {};
    await Promise.all(
      creatorIds.map(async (id) => {
        const { data: rows } = await supabase.rpc("get_creator_booking_profile", { p_creator_id: id });
        const row = (rows || [])[0] as BookingProfile | undefined;
        loaded[id] = row
          ? { ...row, session_prices: normalizePrices(row.session_prices) }
          : { ...DEFAULT_PROFILE, creator_id: id, display_name: list.find((w) => w.creator_id === id)?.creator_name || "Domina" };
      }),
    );
    setProfiles(loaded);
    if (creatorIds.length) {
      const { data: sp } = await supabase
        .from("calendar_specials")
        .select("id,creator_id,special_date,title,description,outfit,min_hours")
        .in("creator_id", creatorIds)
        .gte("special_date", berlinDateKey(new Date()))
        .order("special_date");
      setSpecials(((sp || []) as CalendarSpecial[]).map((s) => ({ ...s, min_hours: s.min_hours == null ? null : Number(s.min_hours) })));
    }
    if (!selected && list[0]) {
      setSelected(list[0].event_date);
      const first = new Date(`${list[0].event_date}T12:00:00`);
      setCursor(new Date(first.getFullYear(), first.getMonth(), 1));
    }
    setLoading(false);
  }, [creatorId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  const grid = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), i - offset + 1));
  }, [cursor]);
  const today = berlinDateKey(new Date());
  const month = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" }).format(cursor);
  const dayWindows = windows.filter((w) => w.event_date === selected);
  const daySpecials = specials.filter((s) => s.special_date === selected);
  const dayFull = dayWindows.length > 0 && dayWindows.every((w) => w.fully_booked);
  const waitlistCreators = Array.from(new Set(dayWindows.map((w) => w.creator_id))).filter((id) => profiles[id]?.waitlist_enabled !== false);

  if (loading) return <section className="bk-card">Kalender wird geladen …</section>;

  return (
    <section className="bk-calendar">
      {message && <p className="bk-error">{message}</p>}
      <div className="bk-card">
        <div className="bk-toolbar">
          <button type="button" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Vorheriger Monat">‹</button>
          <h2>{month}</h2>
          <button type="button" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Nächster Monat">›</button>
        </div>
        <div className="bk-week">{["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((d) => <span key={d}>{d}</span>)}</div>
        <div className="bk-month">
          {grid.map((d) => {
            const key = dayKey(d);
            const ws = windows.filter((w) => w.event_date === key);
            const sp = specials.some((s) => s.special_date === key);
            const full = ws.length > 0 && ws.every((w) => w.fully_booked);
            const modes = Array.from(new Set(ws.map((w) => w.session_mode)));
            return (
              <button
                type="button"
                key={key}
                disabled={key < today}
                className={`bk-day ${d.getMonth() !== cursor.getMonth() ? "outside" : ""} ${selected === key ? "selected" : ""} ${ws.length ? (full ? "full" : "open") : ""} ${sp ? "special" : ""}`}
                onClick={() => setSelected(key)}
              >
                <span>{d.getDate()}</span>
                {ws.length > 0 && <small>{full ? "belegt" : modes.map((m) => SESSION_MODE_LABELS[m]).join(" · ")}</small>}
                {sp && <i title="Special">★</i>}
              </button>
            );
          })}
        </div>
        <p className="bk-hint">Gold = freie Termine · Rot = ausgebucht · ★ = Special</p>
      </div>

      <aside className="bk-card bk-day-panel">
        {!selected ? (
          <p>Wähle einen Tag im Kalender.</p>
        ) : (
          <>
            <span className="bk-eyebrow">{formatDateLong(selected).toUpperCase()}</span>
            {daySpecials.map((s) => (
              <div className="bk-special" key={s.id}>
                <span className="bk-eyebrow">SPECIAL{!creatorId && profiles[s.creator_id] ? ` · ${profiles[s.creator_id].display_name}` : ""}</span>
                <strong>{s.title}</strong>
                {s.min_hours != null && <em>{formatSpecialCondition(s.min_hours)}</em>}
                {s.outfit && <small>Outfit: {s.outfit}</small>}
                <p>{s.description}</p>
              </div>
            ))}
            {dayWindows.length === 0 && <p className="bk-empty">An diesem Tag gibt es keine freien Termine.</p>}
            {dayWindows.map((w) => (
              <article key={w.id} className={`bk-slot ${w.fully_booked ? "full" : ""}`}>
                <div>
                  <strong>{hm(w.starts_at)} – {hm(w.ends_at)} Uhr</strong>
                  <span>
                    <em className={`bk-badge ${w.session_mode}`}>{SESSION_MODE_LABELS[w.session_mode]}</em>
                    {w.is_content_shoot && <em className="bk-badge content">Content</em>}
                    {!creatorId && w.creator_name}
                    {w.session_mode !== "single" && w.duo_partner ? ` mit ${w.duo_partner}` : ""}
                  </span>
                  {w.session_mode === "flex" && <small>Single verfügbar – Duo verfügbar</small>}
                </div>
                <button type="button" disabled={w.fully_booked} onClick={() => setOpen(w)}>
                  {w.fully_booked ? "Belegt" : "Termin anfragen"}
                </button>
              </article>
            ))}
            {dayFull && waitlistCreators.map((id) => (
              <WaitlistForm key={id} creatorId={id} date={selected} defaultName={user?.name} defaultEmail={user?.email} />
            ))}
          </>
        )}
      </aside>

      {open && profiles[open.creator_id] && (
        <BookingPanel
          slot={open}
          profile={profiles[open.creator_id]}
          special={specials.find((s) => s.creator_id === open.creator_id && s.special_date === open.event_date) ?? null}
          loginNext={loginNext}
          onClose={() => setOpen(null)}
          onBooked={() => void load()}
        />
      )}
    </section>
  );
}
