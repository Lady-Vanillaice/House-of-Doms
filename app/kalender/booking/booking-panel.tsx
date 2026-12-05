"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import {
  availableStartTimes,
  BookableWindow,
  BookingProfile,
  BusyRange,
  CalendarSpecial,
  depositPreviewCents,
  durationLabel,
  eur,
  formatDateLong,
  formatSpecialCondition,
  hm,
  restTimePriceCents,
  RestTimeKind,
  SESSION_MODE_LABELS,
  sessionPriceCents,
  SessionType,
  toMinutes,
} from "../../../lib/booking/pricing";
import { berlinToday, CreatorExtras, daysBetween, normalizeExtras, PREP_MIN_DAYS, PREP_PACKAGES, prepMessagesLabel, prepPriceCents } from "../../../lib/booking/extras";
import "./booking.css";

type DurationChoice = number | "ganztags" | "custom";

export function AvailabilityTimeline({ slot, busy }: { slot: BookableWindow; busy: BusyRange[] }) {
  const start = toMinutes(slot.starts_at);
  const end = toMinutes(slot.ends_at);
  const span = Math.max(1, end - start);
  // Wie bei Lady Vanillaice: nur bestätigte (rot) und reservierte (grau) Zeiten werden eingefärbt.
  const painted = busy.filter((b) => b.kind !== "requested");
  return (
    <div className="bk-timeline" aria-label="Belegung an diesem Tag">
      <div className="bk-timelineBar">
        {painted.map((b, i) => {
          const s = Math.max(start, toMinutes(b.starts_at));
          const e = Math.min(end, toMinutes(b.ends_at));
          if (e <= s) return null;
          return (
            <span
              key={i}
              className={`bk-busy ${b.kind}`}
              style={{ left: `${((s - start) / span) * 100}%`, width: `${((e - s) / span) * 100}%` }}
              title={`${hm(b.starts_at)}–${hm(b.ends_at)} ${b.kind === "reserved" ? "reserviert" : "gebucht"}`}
            />
          );
        })}
      </div>
      <div className="bk-timelineLabels">
        <span>{hm(slot.starts_at)}</span>
        <span>{hm(slot.ends_at)}</span>
      </div>
      <div className="bk-legend">
        <span><i className="free" /> frei</span>
        <span><i className="booked" /> gebucht</span>
        <span><i className="reserved" /> reserviert</span>
      </div>
    </div>
  );
}

export default function BookingPanel({
  slot,
  profile,
  special,
  loginNext,
  initialStart,
  onClose,
  onBooked,
}: {
  slot: BookableWindow;
  profile: BookingProfile;
  special: CalendarSpecial | null;
  loginNext: string;
  /** Startzeit aus einem Direktlink (?start=HH:MM). */
  initialStart?: string | null;
  onClose: () => void;
  onBooked?: () => void;
}) {
  const windowMinutes = toMinutes(slot.ends_at) - toMinutes(slot.starts_at);
  // Mindestdauer: Special des Tages oder Extra-Zeit des Zeitfensters (das Strengere gilt).
  const minMinutes = Math.max(special?.min_hours ? Math.round(special.min_hours * 60) : 0, slot.min_minutes ?? 0) || null;
  const durations = useMemo(
    () => profile.offered_durations.filter((m) => m <= windowMinutes && (minMinutes == null || m >= minMinutes)),
    [profile.offered_durations, windowMinutes, minMinutes],
  );

  const [busy, setBusy] = useState<BusyRange[]>([]);
  const [busyLoaded, setBusyLoaded] = useState(false);
  const [sessionType, setSessionType] = useState<SessionType>(slot.session_mode === "single" ? "single" : "duo");
  const [durationChoice, setDurationChoice] = useState<DurationChoice>(durations.includes(60) ? 60 : durations[0] ?? "ganztags");
  const [customMinutes, setCustomMinutes] = useState(Math.max(150, minMinutes ?? 0));
  const [start, setStart] = useState(initialStart ?? "");
  const [restOpen, setRestOpen] = useState(false);
  const [restMinutes, setRestMinutes] = useState(0);
  const [restKind, setRestKind] = useState<RestTimeKind>("unbeaufsichtigt");
  const [extras, setExtras] = useState<CreatorExtras | null>(null);
  const [prepPackage, setPrepPackage] = useState("");
  const [age, setAge] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.rpc("get_window_busy", { p_window_id: slot.id });
      if (!active) return;
      setBusy((data || []) as BusyRange[]);
      setBusyLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [slot.id]);

  useEffect(() => {
    void createClient()
      .rpc("get_creator_extras", { p_creator_id: profile.creator_id })
      .then(({ data }) => setExtras(normalizeExtras((data || [])[0])));
  }, [profile.creator_id]);

  const duration =
    durationChoice === "ganztags" ? windowMinutes : durationChoice === "custom" ? Math.max(15, Math.round(customMinutes / 15) * 15) : durationChoice;
  const startTimes = useMemo(() => availableStartTimes(slot, busy, duration), [slot, busy, duration]);
  useEffect(() => {
    if (!startTimes.includes(start)) setStart(startTimes[0] ?? "");
  }, [startTimes, start]);

  const effectiveType: SessionType = slot.session_mode === "single" ? "single" : slot.session_mode === "duo" ? "duo" : sessionType;
  const restAllowed = profile.rest_time_enabled;
  const effectiveRest = restAllowed && restOpen ? Math.min(restMinutes, duration) : 0;
  const sessionPrice = sessionPriceCents(profile, duration, effectiveType);
  const restPrice = restTimePriceCents(profile, effectiveRest, restKind);
  // Vorbereitung bis zur Session (Zusatz-Paket, nur wenn der Termin mindestens 3 Tage entfernt ist).
  const prepDays = daysBetween(berlinToday(), slot.event_date);
  const prepAllowed = Boolean(extras?.prep_enabled) && prepDays >= PREP_MIN_DAYS;
  const prepPrice = prepAllowed && prepPackage ? prepPriceCents(Number(extras?.prep_prices[prepPackage as "Basis"] ?? 0), prepDays) : 0;
  const total = sessionPrice + restPrice + prepPrice;
  const deposit = depositPreviewCents(profile, total - prepPrice);
  const minTooLong = minMinutes != null && minMinutes > windowMinutes;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!start) {
      setError("Für diese Dauer ist keine Startzeit mehr frei. Bitte wähle eine kürzere Dauer.");
      return;
    }
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = `/anmelden?next=${encodeURIComponent(loginNext)}`;
      return;
    }
    const fd = new FormData(event.currentTarget);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    const intake: Record<string, string> = {};
    for (const key of ["play_world", "experience", "preferences", "taboos", "health", "safeword", "alt_date", "alt_time", "alt_note", "rest_time_note"]) {
      const value = text(key);
      if (value) intake[key] = value;
    }
    if (prepAllowed && prepPackage) intake.prep_package = prepPackage;
    if (durationChoice === "ganztags") intake.duration_choice = "Ganztags";
    if (durationChoice === "custom") intake.duration_choice = "Individuell";
    setSaving(true);
    const { error: rpcError } = await supabase.rpc("request_studio_booking_v2", {
      p_studio_day_id: slot.id,
      p_start: start,
      p_duration_minutes: duration,
      p_session_type: effectiveType,
      p_rest_time_minutes: effectiveRest,
      p_rest_time_kind: effectiveRest > 0 ? restKind : null,
      p_intake: intake,
      p_note: text("message") || null,
      p_age_confirmed: age,
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setDone(true);
    onBooked?.();
  }

  return (
    <div className="bk-backdrop" role="dialog" aria-modal="true">
      <div className="bk-modal">
        <button type="button" className="bk-close" onClick={onClose} aria-label="Schließen">×</button>
        {done ? (
          <div className="bk-done">
            <span className="bk-eyebrow">ANFRAGE GESENDET</span>
            <h2>Vielen Dank.</h2>
            <p>
              Deine Anfrage liegt {profile.display_name} vor. Du bekommst eine Benachrichtigung, sobald der Termin bestätigt oder reserviert ist.
              {deposit !== 0 && " Danach siehst du im Kalender, wie du die Anzahlung leisten kannst."}
            </p>
            <button type="button" className="bk-primary" onClick={onClose}>Schließen</button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <span className="bk-eyebrow">BUCHUNGSANFRAGE · {profile.display_name.toUpperCase()}</span>
            <h2>
              <span className={`bk-badge ${slot.session_mode}`}>{SESSION_MODE_LABELS[slot.session_mode]}</span>
              {slot.is_content_shoot && <span className="bk-badge content">Content</span>}
              {formatDateLong(slot.event_date)}
            </h2>
            {slot.session_mode !== "single" && slot.duo_partner && <p className="bk-partner">mit {slot.duo_partner}</p>}
            <p className="bk-meta">
              {hm(slot.starts_at)} – {hm(slot.ends_at)} Uhr · Ort wird nach der Bestätigung mitgeteilt
            </p>

            {special && (
              <div className="bk-special">
                <span className="bk-eyebrow">SPECIAL</span>
                <strong>{special.title}</strong>
                {special.min_hours != null && <em>{formatSpecialCondition(special.min_hours)}</em>}
                {special.outfit && <small>Outfit: {special.outfit}</small>}
                <p>{special.description}</p>
              </div>
            )}

            {slot.session_mode === "flex" && (
              <fieldset className="bk-choice">
                <legend>Session-Art wählen</legend>
                <p>
                  An diesem Termin ist eine Duo-Session möglich{slot.duo_partner ? ` (mit ${slot.duo_partner})` : ""}. Du kannst aber auch eine Single-Session nur mit {profile.display_name} buchen.
                </p>
                <div>
                  <label className={sessionType === "duo" ? "active" : ""}>
                    <input type="radio" name="session_type" checked={sessionType === "duo"} onChange={() => setSessionType("duo")} />
                    <b>Duo</b>
                    <span>mit {slot.duo_partner || "Partnerin"} &amp; {profile.display_name}</span>
                  </label>
                  <label className={sessionType === "single" ? "active" : ""}>
                    <input type="radio" name="session_type" checked={sessionType === "single"} onChange={() => setSessionType("single")} />
                    <b>Single</b>
                    <span>nur mit {profile.display_name}</span>
                  </label>
                </div>
              </fieldset>
            )}

            {busyLoaded && <AvailabilityTimeline slot={slot} busy={busy} />}

            {minTooLong ? (
              <p className="bk-error">Die Mindestdauer an diesem Tag passt nicht in dieses Zeitfenster.</p>
            ) : (
              <div className="bk-grid">
                <label>
                  Gewünschte Dauer
                  <select
                    value={String(durationChoice)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setDurationChoice(v === "ganztags" || v === "custom" ? v : Number(v));
                    }}
                  >
                    {durations.map((m) => (
                      <option key={m} value={m}>{durationLabel(m)}</option>
                    ))}
                    <option value="ganztags">Ganztags – gesamtes Zeitfenster</option>
                    <option value="custom">Individuell</option>
                  </select>
                </label>
                {durationChoice === "custom" && (
                  <label>
                    Dauer in Minuten
                    <input
                      type="number"
                      min={minMinutes ?? 15}
                      max={windowMinutes}
                      step={15}
                      value={customMinutes}
                      onChange={(e) => setCustomMinutes(Number(e.target.value) || 15)}
                    />
                  </label>
                )}
                <label>
                  Startzeit
                  <select value={start} onChange={(e) => setStart(e.target.value)} disabled={!startTimes.length}>
                    {startTimes.length === 0 && <option value="">Keine Startzeit frei</option>}
                    {startTimes.map((t) => (
                      <option key={t} value={t}>{t} Uhr</option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {restAllowed && (
              <details className="bk-details" open={restOpen} onToggle={(e) => setRestOpen((e.target as HTMLDetailsElement).open)}>
                <summary>+ Liegezeit hinzufügen (optional)</summary>
                <p>Die Liegezeit liegt innerhalb deiner gebuchten Sessiondauer. Der Aufpreis wird mit der Bestätigung verbindlich.</p>
                <div className="bk-grid">
                  <label>
                    Gewünschte Dauer
                    <select value={restMinutes} onChange={(e) => setRestMinutes(Number(e.target.value))}>
                      <option value={0}>Keine Liegezeit</option>
                      {[30, 60, 90, 120].filter((m) => m <= duration).map((m) => (
                        <option key={m} value={m}>{m} Minuten</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Art
                    <select value={restKind} onChange={(e) => setRestKind(e.target.value as RestTimeKind)}>
                      <option value="unbeaufsichtigt">Unbeaufsichtigt ({eur(profile.rest_time_unsupervised_cents)}/Std.)</option>
                      <option value="beaufsichtigt">Beaufsichtigt ({eur(profile.rest_time_supervised_cents)}/Std.)</option>
                    </select>
                  </label>
                </div>
                <label>
                  Hinweis zur Liegezeit (optional)
                  <input name="rest_time_note" maxLength={120} placeholder="z. B. lieber am Ende der Session" />
                </label>
              </details>
            )}

            {prepAllowed && (
              <details className="bk-details" open={Boolean(prepPackage)}>
                <summary>+ Vorbereitung bis zur Session (optional)</summary>
                <p>Bis zu deinem Termin bekommst du Bilder und Sprachnachrichten zur Einstimmung. Der Preis richtet sich nach den Tagen bis zur Session ({prepDays} Tage) und startet nach der Zahlung.</p>
                <div className="bk-prep-options">
                  <label className={!prepPackage ? "active" : ""}><input type="radio" name="prep" checked={!prepPackage} onChange={() => setPrepPackage("")} /> Keine Vorbereitung</label>
                  {PREP_PACKAGES.map((p) => {
                    const weekly = Number(extras?.prep_prices[p.key] ?? 0);
                    if (!weekly) return null;
                    return (
                      <label key={p.key} className={prepPackage === p.key ? "active" : ""}>
                        <input type="radio" name="prep" checked={prepPackage === p.key} onChange={() => setPrepPackage(p.key)} />
                        <b>{p.key}</b> · {prepMessagesLabel(p.perWeek)} · <b>{eur(prepPriceCents(weekly, prepDays))}</b>
                      </label>
                    );
                  })}
                </div>
              </details>
            )}

            <div className="bk-intake">
              <span className="bk-eyebrow">VORAB-INFOS</span>
              <label>Spielwelt / Thema<input name="play_world" maxLength={200} /></label>
              <label>Erfahrung<textarea name="experience" rows={2} maxLength={1500} /></label>
              <label>Vorlieben &amp; Wünsche<textarea name="preferences" rows={3} maxLength={2000} /></label>
              <label>Tabus &amp; Grenzen<textarea name="taboos" rows={2} maxLength={1500} /></label>
              <label>Gesundheitliche Hinweise<textarea name="health" rows={2} maxLength={1000} /></label>
              <label>Safeword<input name="safeword" maxLength={80} /></label>
              <label>Weitere Nachricht<textarea name="message" rows={2} maxLength={2000} /></label>
              <details className="bk-details">
                <summary>+ Ausweichtermin angeben (optional)</summary>
                <div className="bk-grid">
                  <label>Datum<input type="date" name="alt_date" /></label>
                  <label>Uhrzeit<input type="time" name="alt_time" /></label>
                </div>
                <label>Hinweis<input name="alt_note" maxLength={200} /></label>
              </details>
            </div>

            <div className="bk-summary">
              <div><span>Session ({effectiveType === "duo" ? "Duo" : "Single"}, {duration} Min.)</span><b>{eur(sessionPrice)}</b></div>
              {effectiveRest > 0 && <div><span>Liegezeit {effectiveRest} Min. · {restKind}</span><b>{eur(restPrice)}</b></div>}
              {prepPrice > 0 && <div><span>Vorbereitung {prepPackage}</span><b>{eur(prepPrice)}</b></div>}
              <div className="total"><span>Gesamt</span><b>{eur(total)}</b></div>
              {deposit == null ? (
                <small>Die Höhe der Anzahlung legt {profile.display_name} bei der Bestätigung fest. Der Rest wird vor Ort bezahlt.</small>
              ) : deposit > 0 ? (
                <>
                  <div><span>Anzahlung nach Bestätigung</span><b>{eur(deposit)}</b></div>
                  <div><span>Restzahlung vor Ort</span><b>{eur(total - deposit)}</b></div>
                </>
              ) : (
                <small>Keine Anzahlung nötig. Bezahlt wird vor Ort.</small>
              )}
              {effectiveType === "duo" && <small>Duo: Preis je angefangener Stunde und pro Domina.</small>}
            </div>

            <label className="bk-check">
              <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} required />
              <span>Ich bin volljährig (18+) und stimme der vertraulichen Verarbeitung meiner Daten zur Terminvereinbarung zu.</span>
            </label>

            {error && <p className="bk-error">{error}</p>}
            <button className="bk-primary" disabled={saving || !age || !start || minTooLong}>
              {saving ? "Wird gesendet …" : "Termin unverbindlich anfragen"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
