/**
 * Zusatz-Pakete wie bei Lady Vanillaice: Vorbereitung bis zur Session und Langzeiterziehung.
 * Die Wochentage sind ineinander verschachtelt, damit alle Kunden auf dieselben Arbeitstage fallen.
 */

export type PrepPackage = "Basis" | "Plus" | "Intensiv";
export type LongtermPackage = "Basis" | "Intensiv" | "Premium" | "Individuell";

export const PREP_PACKAGES: { key: PrepPackage; perWeek: number; weekdays: number[] }[] = [
  { key: "Basis", perWeek: 1, weekdays: [1] },
  { key: "Plus", perWeek: 2, weekdays: [1, 5] },
  { key: "Intensiv", perWeek: 3, weekdays: [1, 3, 5] },
];

export const LONGTERM_PACKAGES: { key: Exclude<LongtermPackage, "Individuell">; perWeek: number; weekdays: number[]; items: string[] }[] = [
  {
    key: "Basis",
    perWeek: 1,
    weekdays: [1],
    items: ["Du meldest dich jeden Tag einmal schriftlich", "Jede Woche eine neue Aufgabe", "Antwort innerhalb von 24 Stunden"],
  },
  {
    key: "Intensiv",
    perWeek: 3,
    weekdays: [1, 3, 5],
    items: ["Du meldest dich morgens und abends", "3 Aufgaben pro Woche mit Foto-Nachweis", "Ungehorsam wird bestraft", "Schnellere Antworten"],
  },
  {
    key: "Premium",
    perWeek: 5,
    weekdays: [1, 2, 3, 4, 5],
    items: ["Du meldest dich morgens und abends", "5 Aufgaben pro Woche mit Foto-Nachweis", "Ungehorsam wird bestraft", "Schnellere Antworten", "Eine Cam-Session im Monat"],
  },
];

export const PREP_MIN_DAYS = 3;
export const DEFAULT_PREP_PRICES: Record<PrepPackage, number> = { Basis: 5000, Plus: 8500, Intensiv: 11000 };
export const DEFAULT_LONGTERM_PRICES: Record<Exclude<LongtermPackage, "Individuell">, number> = { Basis: 30000, Intensiv: 50000, Premium: 75000 };

export type CreatorExtras = {
  prep_enabled: boolean;
  prep_prices: Partial<Record<PrepPackage, number>>;
  longterm_enabled: boolean;
  longterm_prices: Partial<Record<string, number>>;
  longterm_note: string;
};

const WEEKDAY_SHORT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

export function addDays(iso: string, days: number) {
  const t = new Date(`${iso}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
export const berlinToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

/** Gleiche Rechnung wie public.prep_price_cents: anteilig, mindestens eine Woche, auf 5 € gerundet. */
export function prepPriceCents(weeklyCents: number, days: number) {
  const r5 = (c: number) => Math.round(c / 500) * 500;
  return Math.max(r5(weeklyCents), r5((weeklyCents * Math.max(days, 7)) / 7));
}

export function prepMessagesLabel(perWeek: number) {
  return `${perWeek} Nachricht${perWeek === 1 ? "" : "en"} pro Woche`;
}

/** Nachrichten-Tage: nach dem Start bis zum Tag vor der Session; sonst eine Nachricht am Vortag. */
export function prepDates(pkg: string, fromKey: string, sessionKey: string) {
  const days = (PREP_PACKAGES.find((p) => p.key === pkg) ?? PREP_PACKAGES[0]).weekdays;
  const out: string[] = [];
  for (let d = addDays(fromKey, 1), guard = 0; d < sessionKey && guard < 400; d = addDays(d, 1), guard++) if (days.includes(weekday(d))) out.push(d);
  const before = addDays(sessionKey, -1);
  if (!out.length && before > fromKey) out.push(before);
  return out;
}

/** Aufgaben-Tage einer Langzeiterziehung: ab dem Tag nach dem Start bis vor „Laufzeit bis“. */
export function longtermTaskDates(pkg: string, startKey: string, endKey: string) {
  const days = (LONGTERM_PACKAGES.find((p) => p.key === pkg) ?? LONGTERM_PACKAGES[0]).weekdays;
  const out: string[] = [];
  for (let d = addDays(startKey, 1), guard = 0; d < endKey && guard < 800; d = addDays(d, 1), guard++) if (days.includes(weekday(d))) out.push(d);
  return out;
}

/** „Mo 07.12.“ */
export function formatTaskDate(iso: string) {
  const [, m, d] = iso.split("-");
  return `${WEEKDAY_SHORT[weekday(iso)]} ${d}.${m}.`;
}

/** Laufzeit +1 Monat (31.01. → 28./29.02.). */
export function addOneMonth(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m, d));
  if (t.getUTCDate() !== d) t.setUTCDate(0);
  return t.toISOString().slice(0, 10);
}

export function normalizeExtras(row: Partial<CreatorExtras> | null | undefined): CreatorExtras {
  return {
    prep_enabled: Boolean(row?.prep_enabled),
    prep_prices: { ...DEFAULT_PREP_PRICES, ...(row?.prep_prices ?? {}) },
    longterm_enabled: Boolean(row?.longterm_enabled),
    longterm_prices: { ...DEFAULT_LONGTERM_PRICES, ...(row?.longterm_prices ?? {}) },
    longterm_note: row?.longterm_note ?? "",
  };
}
