/**
 * Ablauf eines Termins mit genauen Zeiten (wie bei Lady Vanillaice), z. B.
 *   14:00–15:00 Session | 15:00–16:00 Liegezeit unbeaufsichtigt | 16:00–17:00 Session
 * Gespeichert als JSON in slot_bookings.session_plan, Zeiten in Minuten ab Mitternacht des Termintags
 * (über Mitternacht > 1440). Unbeaufsichtigte Liegezeit, „Kollegin übernimmt“ und Lücken bleiben
 * im öffentlichen Kalender frei buchbar; Session, Duo-Session und beaufsichtigte Liegezeit blockieren.
 */
export type PlanKind = "session" | "liegezeit" | "kollegin" | "duo";

export type PlanPhase = {
  kind: PlanKind;
  start: number;
  end: number;
  supervised?: boolean;
  colleague?: string;
};

/** Eingabeform im Editor (Uhrzeiten als Text). */
export type PlanDraft = { kind: PlanKind; from: string; to: string; supervised: boolean; colleague: string };

export const PLAN_KIND_LABELS: Record<PlanKind, string> = {
  session: "Session",
  liegezeit: "Liegezeit",
  kollegin: "Kollegin übernimmt",
  duo: "Duo-Session",
};

const pad = (n: number) => String(n).padStart(2, "0");

export function minutesToHm(minutes: number) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export function hmToMinutes(hm: string) {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}

export function isValidHm(hm: string) {
  return /^\d{1,2}:\d{2}$/.test(hm) && Number(hm.split(":")[0]) < 24 && Number(hm.split(":")[1]) < 60;
}

export function isFreePhase(p: Pick<PlanPhase, "kind" | "supervised">) {
  return (p.kind === "liegezeit" && !p.supervised) || p.kind === "kollegin";
}

export function phaseDisplay(p: Pick<PlanPhase, "kind" | "supervised" | "colleague">) {
  const name = p.colleague?.trim();
  if (p.kind === "kollegin") return name ? `Kollegin übernimmt: ${name}` : "Kollegin übernimmt";
  if (p.kind === "duo") return name ? `Duo-Session mit ${name}` : "Duo-Session";
  if (p.kind === "liegezeit") return p.supervised ? "Liegezeit beaufsichtigt" : "Liegezeit unbeaufsichtigt";
  return "Session";
}

export function planToDrafts(plan: PlanPhase[] | null | undefined): PlanDraft[] {
  return (plan ?? []).map((p) => ({
    kind: p.kind,
    from: minutesToHm(p.start),
    to: minutesToHm(p.end),
    supervised: Boolean(p.supervised),
    colleague: p.colleague ?? "",
  }));
}

/**
 * Uhrzeiten → fortlaufende Minuten. Liegt eine Uhrzeit vor der vorherigen, geht es über Mitternacht weiter.
 * Gibt eine Fehlermeldung zurück, wenn etwas nicht passt.
 */
export function draftsToPlan(drafts: PlanDraft[]): { plan: PlanPhase[] } | { error: string } {
  const plan: PlanPhase[] = [];
  let dayOffset = 0;
  let last = -1;
  for (const d of drafts) {
    if (!isValidHm(d.from) || !isValidHm(d.to)) return { error: "Bitte alle Zeiten im Format HH:MM angeben." };
    let start = hmToMinutes(d.from) + dayOffset;
    if (start < last) {
      dayOffset += 1440;
      start += 1440;
    }
    let end = hmToMinutes(d.to) + dayOffset;
    if (end <= start) {
      dayOffset += 1440;
      end += 1440;
    }
    if (end - start > 1440) return { error: "Ein Abschnitt darf höchstens 24 Stunden lang sein." };
    plan.push({
      kind: d.kind,
      start,
      end,
      ...(d.kind === "liegezeit" ? { supervised: d.supervised } : {}),
      ...((d.kind === "kollegin" || d.kind === "duo") && d.colleague.trim() ? { colleague: d.colleague.trim() } : {}),
    });
    last = end;
  }
  return { plan };
}

/** Standard-Ablauf aus der Buchung: eine Session über die ganze Zeit, ggf. mit Liegezeit am Ende. */
export function defaultDrafts(startsAt: string, durationMinutes: number, restMinutes = 0, restKind?: string | null): PlanDraft[] {
  const start = hmToMinutes(startsAt.slice(0, 5));
  const end = start + durationMinutes;
  if (restMinutes > 0 && restMinutes < durationMinutes) {
    return [
      { kind: "session", from: minutesToHm(start), to: minutesToHm(end - restMinutes), supervised: false, colleague: "" },
      { kind: "liegezeit", from: minutesToHm(end - restMinutes), to: minutesToHm(end), supervised: restKind === "beaufsichtigt", colleague: "" },
    ];
  }
  return [{ kind: "session", from: minutesToHm(start), to: minutesToHm(end), supervised: false, colleague: "" }];
}
