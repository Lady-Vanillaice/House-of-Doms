import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { girocodePng } from "./girocode";
import { datum, eur, ibanSchoen, type OeffentlicheRechnung } from "./types";

// Standardschrift kann nur WinAnsi: Zeichen außerhalb (z. B. Emojis) ersetzen.
const clean = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF€„“‚‘’–—…•\n]/g, "");

function lines(font: PDFFont, text: string, size: number, max: number): string[] {
  const out: string[] = [];
  for (const para of clean(text).split("\n")) {
    let cur = "";
    for (const w of para.split(" ")) {
      const t = cur ? cur + " " + w : w;
      if (font.widthOfTextAtSize(t, size) > max && cur) { out.push(cur); cur = w; } else cur = t;
    }
    out.push(cur);
  }
  return out;
}

export async function rechnungPdf(r: OeffentlicheRechnung): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Rechnung ${r.invoice_no}`);
  doc.setAuthor(r.sender_name);
  const page: PDFPage = doc.addPage([595.28, 841.89]);
  const f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
  const grau = rgb(0.4, 0.4, 0.4), rot = rgb(0.545, 0.078, 0.129);
  const L = 56, R = 539;
  const txt = (s: string, x: number, y: number, size = 10, font = f, color = rgb(0, 0, 0)) => page.drawText(clean(s), { x, y, size, font, color });
  const rechts = (s: string, xr: number, y: number, size = 10, font = f) => txt(s, xr - font.widthOfTextAtSize(clean(s), size), y, size, font);

  // Absender oben rechts
  let y = 790;
  rechts(r.sender_name, R, y, 13, fb); y -= 15;
  for (const l of lines(f, r.sender_address, 9, 220)) { rechts(l, R, y, 9); y -= 12; }
  if (r.sender_email) { rechts(r.sender_email, R, y, 9); y -= 12; }
  if (r.tax_number) { rechts(`Steuernummer: ${r.tax_number}`, R, y, 9); y -= 12; }

  // Empfänger
  y = 690;
  txt(`${r.sender_name} · ${r.sender_address.split("\n").join(", ")}`.slice(0, 95), L, y + 16, 7, f, grau);
  txt(r.recipient_name, L, y, 11, fb); y -= 14;
  for (const l of lines(f, r.recipient_address, 10, 250)) { txt(l, L, y); y -= 13; }

  // Kopf
  y = 600;
  txt("Rechnung", L, y, 22, fb, rot);
  y -= 24;
  const kopf: [string, string][] = [["Rechnungsnummer", r.invoice_no], ["Rechnungsdatum", datum(r.issue_date)]];
  if (r.service_date) kopf.push(["Leistungsdatum", datum(r.service_date)]);
  if (r.due_date) kopf.push(["Zahlbar bis", datum(r.due_date)]);
  for (const [k, v] of kopf) { txt(k, L, y, 9, f, grau); txt(v, L + 110, y, 10); y -= 14; }

  // Positionen
  y -= 14;
  page.drawRectangle({ x: L, y: y - 4, width: R - L, height: 18, color: rgb(0.95, 0.93, 0.9) });
  txt("Leistung", L + 6, y, 9, fb); rechts("Menge", 380, y, 9, fb); rechts("Einzelpreis", 460, y, 9, fb); rechts("Betrag", R - 6, y, 9, fb);
  y -= 20;
  for (const it of r.items) {
    const ls = lines(f, it.text, 10, 280);
    ls.forEach((l, i) => txt(l, L + 6, y - i * 13));
    rechts(String(it.qty).replace(".", ","), 380, y); rechts(eur(it.price_cents), 460, y); rechts(eur(Math.round(it.qty * it.price_cents)), R - 6, y);
    y -= 13 * ls.length + 6;
  }
  page.drawLine({ start: { x: 300, y: y + 4 }, end: { x: R, y: y + 4 }, thickness: 0.6, color: grau });
  y -= 10;
  if (r.vat_rate > 0) {
    txt("Nettobetrag", 300, y); rechts(eur(r.net_cents), R - 6, y); y -= 14;
    txt(`zzgl. ${String(r.vat_rate).replace(".", ",")} % USt.`, 300, y); rechts(eur(r.vat_cents), R - 6, y); y -= 16;
  }
  txt("Gesamtbetrag", 300, y, 12, fb); rechts(eur(r.total_cents), R - 6, y, 12, fb); y -= 22;
  if (r.vat_mode === "kleinunternehmer") { for (const l of lines(f, "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).", 9, R - L)) { txt(l, L, y, 9, f, grau); y -= 12; } }
  if (r.note) { y -= 6; for (const l of lines(f, r.note, 10, R - L)) { txt(l, L, y); y -= 13; } }

  // Zahlung + GiroCode
  y = Math.min(y - 20, 250);
  page.drawRectangle({ x: L, y: y - 130, width: R - L, height: 140, borderColor: rgb(0.85, 0.8, 0.72), borderWidth: 1 });
  txt("Bitte überweisen an", L + 14, y - 12, 11, fb);
  const zahl: [string, string][] = [["Empfänger", r.account_holder], ["IBAN", ibanSchoen(r.iban)]];
  if (r.bic) zahl.push(["BIC", r.bic]);
  zahl.push(["Betrag", eur(r.total_cents)], ["Verwendungszweck", r.invoice_no]);
  let zy = y - 32;
  for (const [k, v] of zahl) { txt(k, L + 14, zy, 9, f, grau); txt(v, L + 120, zy, 10); zy -= 15; }
  try {
    const png = await doc.embedPng(await girocodePng({ empfaenger: r.account_holder, iban: r.iban, bic: r.bic, betragCent: r.total_cents, zweck: r.invoice_no }, 400));
    page.drawImage(png, { x: R - 128, y: y - 124, width: 114, height: 114 });
    txt("Mit der Banking-App scannen", R - 250, y - 120, 8, f, grau);
  } catch { /* ungültige IBAN: ohne QR-Code */ }

  if (r.footer) { let fy = 60; for (const l of lines(f, r.footer, 8, R - L)) { txt(l, L, fy, 8, f, grau); fy -= 10; } }
  txt("Erstellt mit House of Doms", L, 30, 7, f, grau);
  return doc.save();
}
