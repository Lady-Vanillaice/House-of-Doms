// Gemeinsame Buchungslogik für House of Doms.
// Die Regeln entsprechen den Datenbankfunktionen in
// supabase/migrations/042_booking_payments_specials_waitlist.sql
// (booking_session_price_cents, booking_rest_time_price_cents, request_studio_booking_v2).
// Die Datenbank rechnet beim Absenden verbindlich nach; hier geht es um die Vorschau im Formular.

export type SessionMode = "single" | "duo" | "flex";
export type SessionType = "single" | "duo";
export type RestTimeKind = "unbeaufsichtigt" | "beaufsichtigt";
export type DepositMode = "none" | "manual" | "fixed" | "percent";
export type BookingStatus = "requested" | "waiting_deposit" | "confirmed" | "booked" | "declined" | "cancelled" | "completed";
export type DepositStatus = "none" | "open" | "paid" | "exempt";
export type ExemptionReason = "regular_customer" | "trust" | "exception" | "colleague_guarantees" | "spontaneous";

export type PriceEntry = { minutes: number; price_cents: number };

export type BookingProfile = {
  creator_id: string;
  display_name: string;
  session_prices: PriceEntry[];
  hourly_price_cents: number;
  duo_hourly_price_cents: number;
  offered_durations: number[];
  rest_time_enabled: boolean;
  rest_time_unsupervised_cents: number;
  rest_time_supervised_cents: number;
  deposit_mode: DepositMode;
  deposit_value: number;
  reservation_hold_hours: number;
  waitlist_enabled: boolean;
  booking_audience: "all" | "members";
};

export type BookingSettings = Omit<BookingProfile, "display_name"> & { deposit_instructions: string };

export const DEFAULT_PROFILE: Omit<BookingProfile, "creator_id" | "display_name"> = {
  session_prices: [
    { minutes: 30, price_cents: 20000 },
    { minutes: 60, price_cents: 30000 },
    { minutes: 90, price_cents: 50000 },
    { minutes: 120, price_cents: 60000 },
  ],
  hourly_price_cents: 30000,
  duo_hourly_price_cents: 30000,
  offered_durations: [30, 60, 90, 120, 180, 240, 300, 360, 420],
  rest_time_enabled: true,
  rest_time_unsupervised_cents: 15000,
  rest_time_supervised_cents: 25000,
  deposit_mode: "manual",
  deposit_value: 0,
  reservation_hold_hours: 24,
  waitlist_enabled: true,
  booking_audience: "all",
};

export type BookableWindow = {
  id: string;
  house_id: string;
  creator_id: string;
  creator_name: string;
  event_date: string;
  starts_at: string;
  ends_at: string;
  studio_name: string;
  room: string | null;
  session_mode: SessionMode;
  duo_partner: string | null;
  is_content_shoot: boolean;
  buffer_minutes: number;
  fully_booked: boolean;
  /** Extra-Zeit: Mindestbuchung in Minuten für dieses Zeitfenster. */
  min_minutes?: number | null;
  /** Tag ist vorläufig: noch nicht fix, Anfragen erwünscht. */
  tentative?: boolean;
};

export type CamTime = { id: string; creator_id: string; cam_date: string; starts_at: string; ends_at: string; note: string | null };
export type Vacation = { id: string; creator_id: string; starts_on: string; ends_on: string };

/** „3 Stunden“, „1,5 Stunden“ */
export function formatMinHours(minutes: number) {
  const h = minutes / 60;
  return `${h.toLocaleString("de-DE", { maximumFractionDigits: 1 })} ${h === 1 ? "Stunde" : "Stunden"}`;
}

/** „ab 3h“ */
export function minHoursShort(minutes: number) {
  return `ab ${(minutes / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 })}h`;
}

export type BusyRange = {
  starts_at: string;
  ends_at: string;
  kind: "booked" | "single_only" | "reserved" | "requested";
  buffer_minutes: number;
};

export type CalendarSpecial = {
  id: string;
  creator_id: string;
  special_date: string;
  title: string;
  description: string;
  outfit: string | null;
  min_hours: number | null;
  /** Anzahl: nach so vielen Buchungen an dem Tag verschwindet das Special. */
  max_count?: number | null;
  booked_count?: number;
  sold_out?: boolean;
};

export const STEP_MINUTES = 15;

export const EXEMPTION_LABELS: Record<ExemptionReason, string> = {
  regular_customer: "Stammkunde",
  trust: "Vertrauensbasis",
  exception: "Ausnahme",
  colleague_guarantees: "Kollegin bürgt",
  spontaneous: "Spontaner Termin",
};

export const STATUS_LABELS: Record<BookingStatus, string> = {
  requested: "Angefragt",
  waiting_deposit: "Anzahlung ausstehend",
  confirmed: "Bestätigt",
  booked: "Bestätigt",
  declined: "Abgelehnt",
  cancelled: "Storniert",
  completed: "Abgeschlossen",
};

export const SESSION_MODE_LABELS: Record<SessionMode, string> = {
  single: "Single",
  duo: "Duo",
  flex: "Flex",
};

export const eur = (cents: number | null | undefined) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((cents || 0) / 100);

export const hm = (value: string | null | undefined) => (value ? value.slice(0, 5) : "");

export function toMinutes(value: string) {
  const [h, m] = value.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

export function fromMinutes(total: number) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function durationLabel(minutes: number) {
  const hours = minutes / 60;
  const hoursText = hours.toLocaleString("de-DE", { maximumFractionDigits: 2 });
  return `${minutes} Minuten (${hoursText} Std.)`;
}

export function normalizePrices(value: unknown): PriceEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => ({ minutes: Number((entry as PriceEntry)?.minutes), price_cents: Number((entry as PriceEntry)?.price_cents) }))
    .filter((entry) => Number.isFinite(entry.minutes) && entry.minutes > 0 && Number.isFinite(entry.price_cents) && entry.price_cents >= 0)
    .sort((a, b) => a.minutes - b.minutes);
}

/** Single: Festpreis für die Dauer, sonst anteiliger Stundenpreis. Duo: je angefangener Stunde und pro Person. */
export function sessionPriceCents(profile: Pick<BookingProfile, "session_prices" | "hourly_price_cents" | "duo_hourly_price_cents">, minutes: number, type: SessionType) {
  if (!minutes || minutes <= 0) return 0;
  if (type === "duo") return Math.ceil(minutes / 60) * profile.duo_hourly_price_cents * 2;
  const fixed = normalizePrices(profile.session_prices).find((entry) => entry.minutes === minutes);
  return fixed ? fixed.price_cents : Math.round((minutes / 60) * profile.hourly_price_cents);
}

export function restTimePriceCents(profile: Pick<BookingProfile, "rest_time_unsupervised_cents" | "rest_time_supervised_cents">, minutes: number, kind: RestTimeKind) {
  if (!minutes || minutes <= 0) return 0;
  const rate = kind === "beaufsichtigt" ? profile.rest_time_supervised_cents : profile.rest_time_unsupervised_cents;
  return Math.round((minutes / 60) * rate);
}

/** Vorgeschlagene Anzahlung. null = die Domina legt den Betrag bei der Bestätigung fest. */
export function depositPreviewCents(profile: Pick<BookingProfile, "deposit_mode" | "deposit_value">, totalCents: number): number | null {
  switch (profile.deposit_mode) {
    case "none":
      return 0;
    case "fixed":
      return Math.min(profile.deposit_value, totalCents);
    case "percent":
      return Math.round((totalCents * profile.deposit_value) / 100);
    default:
      return null;
  }
}

/**
 * Alle Startzeiten im 15-Minuten-Raster, bei denen die gewünschte Dauer ins Zeitfenster passt
 * und sich (inklusive Puffer) nicht mit bestehenden Buchungen überschneidet.
 */
export function availableStartTimes(window: Pick<BookableWindow, "event_date" | "starts_at" | "ends_at" | "buffer_minutes">, busy: BusyRange[], durationMinutes: number, now = new Date()) {
  const start = toMinutes(window.starts_at);
  const end = toMinutes(window.ends_at);
  const buffer = window.buffer_minutes ?? 0;
  const today = berlinDateKey(now);
  const nowMinutes = window.event_date === today ? berlinMinutes(now) : window.event_date < today ? Number.POSITIVE_INFINITY : -1;
  const ranges = busy.map((b) => ({ s: toMinutes(b.starts_at) - buffer, e: toMinutes(b.ends_at) + buffer }));
  const times: string[] = [];
  for (let t = start; t + durationMinutes <= end; t += STEP_MINUTES) {
    if (t < nowMinutes) continue;
    const reqEnd = t + durationMinutes;
    if (!ranges.some((r) => t < r.e && reqEnd > r.s)) times.push(fromMinutes(t));
  }
  return times;
}

export function berlinDateKey(date: Date) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function berlinMinutes(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

export function formatDateLong(dateKey: string) {
  return new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${dateKey}T12:00:00`));
}

export function formatSpecialCondition(minHours: number | null | undefined) {
  if (minHours == null || !Number.isFinite(minHours) || minHours <= 0) return "";
  const amount = Number(minHours).toLocaleString("de-DE", { maximumFractionDigits: 2 });
  return `Mindestens ${amount} ${Number(minHours) === 1 ? "Stunde" : "Stunden"} Session`;
}

export function holdRemaining(untilIso: string | null) {
  if (!untilIso) return null;
  const diff = new Date(untilIso).getTime() - Date.now();
  if (diff <= 0) return null;
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  return h >= 1 ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}
