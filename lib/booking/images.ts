/**
 * Kalender- und Statusbilder zum Teilen (wie bei Lady Vanillaice), im Browser mit Canvas gezeichnet.
 *  - Kalenderbild: 1080 px breit, freie Zeitfenster mit Belegung, Urlaub unten.
 *  - Statusbilder: 1080 × 1920 (WhatsApp-/Instagram-Status).
 */

export const IMG_COLORS = {
  background: "#0b0a0d",
  card: "#141118",
  gold: "#d6b56a",
  softGold: "#8f7448",
  text: "#f7f2f8",
  muted: "#aaa1ae",
  free: "rgba(214,181,106,0.50)",
  booked: "rgba(127,36,56,0.75)",
  reserved: "rgba(110,110,115,0.95)",
  vacation: "rgba(249,115,22,0.85)",
};

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = "Arial, Helvetica, sans-serif";

export type ImageWindow = {
  id: string;
  event_date: string;
  starts_at: string;
  ends_at: string;
  studio_name: string;
  session_mode: string;
  duo_partner: string | null;
  is_content_shoot: boolean;
  min_minutes?: number | null;
  fully_booked: boolean;
  busy: { starts_at: string; ends_at: string; kind: string }[];
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hm = (t: string) => t.slice(0, 5);
const dateLabel = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
const monthLabel = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("de-DE", { month: "long", year: "numeric" });

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = word;
      } else line = test;
    }
    out.push(line);
  }
  return out;
}

function frame(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = IMG_COLORS.background;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w * 0.8, 0, 0, w * 0.8, 0, w * 0.9);
  g.addColorStop(0, "rgba(90,40,110,0.28)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = IMG_COLORS.gold;
  ctx.lineWidth = 3;
  ctx.strokeRect(52, 52, w - 104, h - 104);
  ctx.strokeStyle = IMG_COLORS.softGold;
  ctx.lineWidth = 1;
  ctx.strokeRect(65, 65, w - 130, h - 130);
}

function crown(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  ctx.fillStyle = IMG_COLORS.gold;
  ctx.beginPath();
  ctx.moveTo(cx - 46, cy + 22);
  ctx.lineTo(cx - 52, cy - 18);
  ctx.lineTo(cx - 24, cy + 2);
  ctx.lineTo(cx, cy - 30);
  ctx.lineTo(cx + 24, cy + 2);
  ctx.lineTo(cx + 52, cy - 18);
  ctx.lineTo(cx + 46, cy + 22);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(cx - 46, cy + 28, 92, 8);
  ctx.restore();
}

function legendItem(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, label: string) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y - 14, 30, 16);
  ctx.fillStyle = IMG_COLORS.text;
  ctx.font = `18px ${SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(label, x + 40, y);
}

export function windowTag(w: ImageWindow, showDuoName: boolean) {
  const parts: string[] = [];
  if (w.session_mode === "duo") parts.push(`DUO${showDuoName && w.duo_partner ? ` · ${w.duo_partner}` : ""}`);
  else if (w.session_mode === "flex") parts.push(`FLEX${showDuoName && w.duo_partner ? ` · DUO MIT ${w.duo_partner}` : ""}`);
  else parts.push("SINGLE");
  if (w.is_content_shoot) parts.push("CONTENT");
  if (w.min_minutes) parts.push(`AB ${String(Math.round((w.min_minutes / 60) * 10) / 10).replace(".", ",")} STD.`);
  if (w.fully_booked) parts.push("AUSGEBUCHT");
  return parts.join(" · ");
}

/** Kalenderbild mit allen übergebenen Zeitfenstern, nach Monat gruppiert. */
export function drawCalendarImage(opts: { name: string; windows: ImageWindow[]; vacations: { starts_on: string; ends_on: string }[]; showDuoName: boolean; footer: string }) {
  const width = 1080;
  const header = 300;
  const legend = 80;
  const monthHead = 86;
  const row = 196;
  const months = new Map<string, ImageWindow[]>();
  for (const w of opts.windows) months.set(w.event_date.slice(0, 7), [...(months.get(w.event_date.slice(0, 7)) ?? []), w]);
  const footerH = 160 + opts.vacations.length * 38;
  const height = Math.max(1350, header + legend + [...months.values()].reduce((s, l) => s + monthHead + l.length * row, 0) + footerH);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  frame(ctx, width, height);
  crown(ctx, width / 2, 140);
  ctx.textAlign = "center";
  ctx.fillStyle = IMG_COLORS.gold;
  ctx.font = `46px ${SERIF}`;
  ctx.fillText(opts.name.toUpperCase(), width / 2, 226);
  ctx.fillStyle = IMG_COLORS.text;
  ctx.font = `22px ${SANS}`;
  ctx.fillText("F R E I E   T E R M I N E", width / 2, 266);

  let y = header;
  ctx.textAlign = "left";
  legendItem(ctx, 100, y + 40, IMG_COLORS.free, "frei");
  legendItem(ctx, 220, y + 40, IMG_COLORS.booked, "belegt");
  legendItem(ctx, 360, y + 40, IMG_COLORS.reserved, "reserviert");
  if (opts.vacations.length) legendItem(ctx, 530, y + 40, IMG_COLORS.vacation, "Urlaub");
  y += legend;

  if (!opts.windows.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = IMG_COLORS.muted;
    ctx.font = `30px ${SERIF}`;
    ctx.fillText("Aktuell keine freien Termine.", width / 2, y + 120);
  }

  for (const [key, list] of [...months.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    ctx.fillStyle = "rgba(214,181,106,0.08)";
    ctx.fillRect(80, y, width - 160, monthHead - 12);
    ctx.textAlign = "center";
    ctx.fillStyle = IMG_COLORS.gold;
    ctx.font = `bold 36px ${SERIF}`;
    ctx.fillText(monthLabel(`${key}-01`).toUpperCase(), width / 2, y + 50);
    y += monthHead;
    for (const w of list) {
      const x = 80;
      const cw = width - 160;
      ctx.fillStyle = IMG_COLORS.card;
      ctx.fillRect(x, y, cw, row - 18);
      ctx.strokeStyle = "rgba(214,181,106,0.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, cw, row - 18);
      ctx.textAlign = "left";
      ctx.fillStyle = IMG_COLORS.gold;
      ctx.font = `bold 24px ${SANS}`;
      ctx.fillText(dateLabel(w.event_date), x + 28, y + 40);
      ctx.fillStyle = IMG_COLORS.text;
      ctx.font = `34px ${SERIF}`;
      ctx.fillText(`${hm(w.starts_at)} – ${hm(w.ends_at)} Uhr`, x + 28, y + 86);
      ctx.textAlign = "right";
      ctx.font = `20px ${SANS}`;
      ctx.fillText(w.studio_name || "Studio", x + cw - 28, y + 40);
      ctx.fillStyle = IMG_COLORS.gold;
      ctx.font = `bold 16px ${SANS}`;
      ctx.fillText(windowTag(w, opts.showDuoName), x + cw - 28, y + 84);
      // Belegungsbalken
      const bx = x + 28;
      const bw = cw - 56;
      const by = y + 112;
      const s0 = toMin(w.starts_at);
      const span = Math.max(1, toMin(w.ends_at) - s0);
      ctx.fillStyle = w.fully_booked ? IMG_COLORS.booked : IMG_COLORS.free;
      ctx.fillRect(bx, by, bw, 26);
      for (const b of w.busy.filter((b) => b.kind !== "requested")) {
        const a = Math.max(0, toMin(b.starts_at) - s0);
        const e = Math.min(span, toMin(b.ends_at) - s0);
        if (e <= a) continue;
        ctx.fillStyle = b.kind === "reserved" ? IMG_COLORS.reserved : IMG_COLORS.booked;
        ctx.fillRect(bx + (a / span) * bw, by, ((e - a) / span) * bw, 26);
      }
      ctx.fillStyle = IMG_COLORS.muted;
      ctx.font = `15px ${SANS}`;
      ctx.textAlign = "left";
      ctx.fillText(hm(w.starts_at), bx, by + 48);
      ctx.textAlign = "right";
      ctx.fillText(hm(w.ends_at), bx + bw, by + 48);
      y += row;
    }
  }

  ctx.textAlign = "center";
  ctx.fillStyle = IMG_COLORS.softGold;
  ctx.font = `18px ${SANS}`;
  ctx.fillText(opts.footer.toUpperCase(), width / 2, height - 116 - opts.vacations.length * 38);
  opts.vacations.forEach((v, i) => {
    ctx.fillStyle = IMG_COLORS.vacation;
    ctx.font = `bold 18px ${SANS}`;
    const f = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString("de-DE");
    ctx.fillText(`${f(v.starts_on)} – ${f(v.ends_on)} · URLAUB`, width / 2, height - 98 - (opts.vacations.length - 1 - i) * 38);
  });
  return canvas;
}

export type StatusCard = {
  key: string;
  eyebrow: string;
  title: string;
  intro?: string;
  rows?: { label: string; value: string; note?: string }[];
  bullets?: string[];
  closing?: string;
  note?: string;
};

/** Statusbild 1080 × 1920. */
export function drawStatusCard(card: StatusCard, name: string, footer: string) {
  const w = 1080;
  const h = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  frame(ctx, w, h);
  crown(ctx, w / 2, 190);
  ctx.textAlign = "center";
  ctx.fillStyle = IMG_COLORS.gold;
  ctx.font = `bold 26px ${SANS}`;
  ctx.fillText(card.eyebrow.toUpperCase().split("").join(" "), w / 2, 300);
  ctx.fillStyle = IMG_COLORS.text;
  ctx.font = `84px ${SERIF}`;
  let y = 400;
  for (const line of wrapText(ctx, card.title, w - 240)) {
    ctx.fillText(line, w / 2, y);
    y += 92;
  }
  ctx.strokeStyle = "rgba(214,181,106,0.5)";
  ctx.beginPath();
  ctx.moveTo(w / 2 - 120, y - 30);
  ctx.lineTo(w / 2 + 120, y - 30);
  ctx.stroke();
  y += 30;
  if (card.intro) {
    ctx.fillStyle = IMG_COLORS.muted;
    ctx.font = `32px ${SANS}`;
    for (const line of wrapText(ctx, card.intro, w - 260)) {
      ctx.fillText(line, w / 2, y);
      y += 46;
    }
    y += 30;
  }
  for (const r of card.rows ?? []) {
    ctx.fillStyle = IMG_COLORS.card;
    ctx.fillRect(150, y - 50, w - 300, r.note ? 116 : 84);
    ctx.textAlign = "left";
    ctx.fillStyle = IMG_COLORS.text;
    ctx.font = `36px ${SERIF}`;
    ctx.fillText(r.label, 185, y);
    ctx.textAlign = "right";
    ctx.fillStyle = IMG_COLORS.gold;
    ctx.font = `bold 38px ${SANS}`;
    ctx.fillText(r.value, w - 185, y);
    if (r.note) {
      ctx.textAlign = "left";
      ctx.fillStyle = IMG_COLORS.muted;
      ctx.font = `24px ${SANS}`;
      ctx.fillText(r.note, 185, y + 38);
    }
    y += r.note ? 136 : 104;
  }
  for (const b of card.bullets ?? []) {
    const [title, text] = b.split("|");
    ctx.textAlign = "center";
    ctx.fillStyle = IMG_COLORS.gold;
    ctx.font = `bold 34px ${SANS}`;
    ctx.fillText(`✦ ${title}`, w / 2, y);
    y += 46;
    if (text) {
      ctx.fillStyle = IMG_COLORS.muted;
      ctx.font = `28px ${SANS}`;
      for (const line of wrapText(ctx, text, w - 300)) {
        ctx.fillText(line, w / 2, y);
        y += 40;
      }
    }
    y += 26;
  }
  if (card.closing) {
    ctx.textAlign = "center";
    ctx.fillStyle = IMG_COLORS.text;
    ctx.font = `italic 32px ${SERIF}`;
    for (const line of wrapText(ctx, card.closing, w - 260)) {
      ctx.fillText(line, w / 2, y);
      y += 44;
    }
  }
  ctx.textAlign = "center";
  ctx.fillStyle = IMG_COLORS.gold;
  ctx.font = `40px ${SERIF}`;
  ctx.fillText(name, w / 2, h - 230);
  if (card.note) {
    ctx.fillStyle = IMG_COLORS.muted;
    ctx.font = `24px ${SANS}`;
    ctx.fillText(card.note, w / 2, h - 180);
  }
  ctx.fillStyle = IMG_COLORS.softGold;
  ctx.font = `20px ${SANS}`;
  ctx.fillText(footer.toUpperCase(), w / 2, h - 120);
  return canvas;
}

export async function downloadCanvas(canvas: HTMLCanvasElement, filename: string) {
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Das Bild konnte nicht erstellt werden.");
  const file = new File([blob], filename, { type: "image/png" });
  // Auf dem Handy direkt teilen (WhatsApp-Status), sonst herunterladen.
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [file] }) && /Mobi|Android|iPhone/i.test(navigator.userAgent)) {
    try {
      await nav.share({ files: [file], title: filename });
      return;
    } catch {
      /* abgebrochen → herunterladen */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
