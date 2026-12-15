"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import {
  BookableWindow,
  BookingProfile,
  berlinDateKey,
  CalendarSpecial,
  CamTime,
  DEFAULT_PROFILE,
  formatDateLong,
  formatSpecialCondition,
  formatMinHours,
  hm,
  minHoursShort,
  normalizePrices,
  SESSION_MODE_LABELS,
  Vacation,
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
  const [cams, setCams] = useState<CamTime[]>([]);
  const [vacations, setVacations] = useState<Vacation[]>([]);
  const [linkedStart, setLinkedStart] = useState<string | null>(null);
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
          : { ...DEFAULT_PROFILE, creator_id: id, display_name: list.find((w) => w.creator_id === id)?.creator_name || "Member of the House" };
      }),
    );
    setProfiles(loaded);
    if (creatorIds.length) {
      const todayKey = berlinDateKey(new Date());
      const [{ data: camRows }, { data: vacRows }] = await Promise.all([
        supabase.from("calendar_cam_times").select("id,creator_id,cam_date,starts_at,ends_at,note").in("creator_id", creatorIds).gte("cam_date", todayKey).order("cam_date"),
        supabase.from("domina_vacations").select("id,creator_id,starts_on,ends_on").in("creator_id", creatorIds).gte("ends_on", todayKey),
      ]);
      setCams((camRows || []) as CamTime[]);
      setVacations((vacRows || []) as Vacation[]);
      let { data: sp, error: spErr } = await supabase.rpc("get_calendar_specials", { p_creator_ids: creatorIds });
      if (spErr) {
        // Fallback, solange das Datenbank-Update (061) noch nicht eingespielt ist.
        ({ data: sp } = await supabase.from("calendar_specials").select("id,creator_id,special_date,title,description,outfit,min_hours").in("creator_id", creatorIds).gte("special_date", todayKey).order("special_date"));
      }
      // Ausgebuchte Specials (Anzahl erreicht) und Specials ohne freie Zeit an dem Tag werden ausgeblendet.
      const freeOn = (creator: string, day: string) => list.some((w) => w.creator_id === creator && w.event_date === day && !w.fully_booked);
      const hasWindows = (creator: string, day: string) => list.some((w) => w.creator_id === creator && w.event_date === day);
      setSpecials(((sp || []) as CalendarSpecial[])
        .filter((s) => !s.sold_out && (!hasWindows(s.creator_id, s.special_date) || freeOn(s.creator_id, s.special_date)))
        .map((s) => ({ ...s, min_hours: s.min_hours == null ? null : Number(s.min_hours) })));
    }
    // Direktlink: ?date=JJJJ-MM-TT&start=HH:MM öffnet den Tag (und das passende Zeitfenster).
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const linkedDate = params?.get("date") ?? "";
    const linkedTime = params?.get("start") ?? "";
    if (!selected && /^\d{4}-\d{2}-\d{2}$/.test(linkedDate)) {
      setSelected(linkedDate);
      const d = new Date(`${linkedDate}T12:00:00`);
      setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
      if (/^\d{2}:\d{2}$/.test(linkedTime)) {
        const match = list.find((w) => w.event_date === linkedDate && !w.fully_booked && hm(w.starts_at) <= linkedTime && linkedTime < hm(w.ends_at));
        if (match) {
          setLinkedStart(linkedTime);
          setOpen(match);
        }
      }
    } else if (!selected && list[0]) {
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
  // Urlaub gilt pro Domina: Im gemeinsamen Kalender verschwinden nur ihre Zeitfenster,
  // der Tag ist erst ganz gesperrt, wenn sonst niemand frei hat.
  const vacationIds = (key: string) => new Set(vacations.filter((v) => key >= v.starts_on && key <= v.ends_on).map((v) => v.creator_id));
  const windowsOn = (key: string) => {
    const away = vacationIds(key);
    return windows.filter((w) => w.event_date === key && !away.has(w.creator_id));
  };
  const dayWindows = selected ? windowsOn(selected) : [];
  const daySpecials = specials.filter((s) => s.special_date === selected);
  const dayFull = dayWindows.length > 0 && dayWindows.every((w) => w.fully_booked);
  const onVacation = (key: string) => vacationIds(key).size > 0 && windowsOn(key).length === 0;
  const dayAway = selected ? Array.from(vacationIds(selected)) : [];
  const dayCams = cams.filter((c) => c.cam_date === selected);
  const dayVacation = selected ? onVacation(selected) : false;
  const dayMin = Math.max(0, ...dayWindows.filter((w) => !w.fully_booked).map((w) => w.min_minutes ?? 0)) || null;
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
            const ws = windowsOn(key);
            const sp = specials.some((s) => s.special_date === key);
            const full = ws.length > 0 && ws.every((w) => w.fully_booked);
            const modes = Array.from(new Set(ws.map((w) => w.session_mode)));
            const vac = onVacation(key);
            const cam = cams.some((c) => c.cam_date === key);
            const min = Math.max(0, ...ws.filter((w) => !w.fully_booked).map((w) => w.min_minutes ?? 0)) || null;
            const content = ws.some((w) => w.is_content_shoot && !w.fully_booked);
            const tentative = ws.some((w) => w.tentative && !w.fully_booked);
            return (
              <button
                type="button"
                key={key}
                disabled={key < today || vac}
                className={`bk-day ${d.getMonth() !== cursor.getMonth() ? "outside" : ""} ${selected === key ? "selected" : ""} ${vac ? "vacation" : ws.length ? (full ? "full" : "open") : cam ? "cam" : ""} ${sp ? "special" : ""}`}
                onClick={() => setSelected(key)}
              >
                <span>{d.getDate()}</span>
                {key >= today && (
                  <span className="bk-tags">
                    {sp && <b>Special</b>}
                    {!full && !vac && tentative && <b className="tentative">Vorläufig</b>}
                    {!full && !vac && content && <b>Content</b>}
                    {cam && <b className="cam">Cam</b>}
                    {!full && !vac && min && <b>Extra</b>}
                  </span>
                )}
                {vac ? (
                  <small className="bk-vacation-tag">Urlaub</small>
                ) : ws.length > 0 ? (
                  <small>{full ? "belegt" : modes.map((m) => SESSION_MODE_LABELS[m]).join(" · ")}{!full && min ? ` · ${minHoursShort(min)}` : ""}</small>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="bk-hint">Gold = freie Termine · Rot = ausgebucht · Orange = Urlaub · Lila = Cam · Extra = Mindestbuchung</p>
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
            {dayAway.length > 0 && (
              <div className="bk-vacation">
                <strong>Urlaub{!creatorId ? ` · ${dayAway.map((id) => profiles[id]?.display_name || "Member of the House").join(", ")}` : ""}</strong>
                <p>{dayVacation ? "An diesem Tag sind keine Sessions möglich." : "Bei den anderen Members of the House kannst du trotzdem buchen."}</p>
              </div>
            )}
            {dayCams.length > 0 && (
              <div className="bk-cam">
                <span className="bk-eyebrow">CAMSESSION{!creatorId && profiles[dayCams[0].creator_id] ? ` · ${profiles[dayCams[0].creator_id].display_name}` : ""}</span>
                {dayCams.map((c) => (
                  <div key={c.id}>
                    <strong>{hm(c.starts_at)} – {hm(c.ends_at)} Uhr</strong>
                    {c.note && <p>{c.note}</p>}
                  </div>
                ))}
                <p>An diesem Tag gibt es Cam-Sessions, also Online-Erziehung live per Cam.</p>
              </div>
            )}
            {dayWindows.some((w) => w.tentative && !w.fully_booked) && (
              <div className="bk-extra bk-tentative">
                <span className="bk-eyebrow">VORLÄUFIG</span>
                <p>Dieser Tag ist noch nicht fix. Anfragen sind ausdrücklich erwünscht, du bekommst eine Rückmeldung.</p>
              </div>
            )}
            {dayMin && !dayFull && (
              <div className="bk-extra">
                <span className="bk-eyebrow">EXTRA-ZEIT · MINDESTBUCHUNG</span>
                <p>Frei {dayWindows.filter((w) => !w.fully_booked).map((w) => `${hm(w.starts_at)}–${hm(w.ends_at)}`).join(", ")} Uhr</p>
                <strong>Mindestens {formatMinHours(dayMin)} Session</strong>
                <small>An diesem Tag können nur Sessions ab dieser Dauer gebucht werden.</small>
              </div>
            )}
            {dayWindows.length === 0 && !dayVacation && dayCams.length === 0 && <p className="bk-empty">An diesem Tag gibt es keine freien Termine.</p>}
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
                  {w.studio_name && <small>Studio: {w.studio_name}{w.room ? ` · ${w.room}` : ""}</small>}
                  {w.tentative && !w.fully_booked && <small>Vorläufig · Anfragen erwünscht</small>}
                  {w.session_mode === "flex" && <small>Single verfügbar – Duo verfügbar</small>}
                  {w.min_minutes && !w.fully_booked ? <small>Extra-Zeit · {minHoursShort(w.min_minutes)}</small> : null}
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
          initialStart={linkedStart}
          onClose={() => {
            setOpen(null);
            setLinkedStart(null);
          }}
          onBooked={() => void load()}
        />
      )}
    </section>
  );
}
