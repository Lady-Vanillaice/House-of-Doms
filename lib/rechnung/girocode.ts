// GiroCode (EPC-QR, Version 002): Banking-Apps füllen Empfänger, IBAN, Betrag und Verwendungszweck automatisch aus.
import QRCode from "qrcode";

export type Ueberweisung = { empfaenger: string; iban: string; bic?: string; betragCent: number; zweck: string };

export function epcPayload(t: Ueberweisung): string {
  const iban = t.iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) throw new Error("Ungültige IBAN");
  if (t.betragCent < 1 || t.betragCent > 99_999_999_999) throw new Error("Ungültiger Betrag");
  return ["BCD", "002", "1", "SCT", (t.bic ?? "").trim(), t.empfaenger.trim().slice(0, 70), iban,
    `EUR${(t.betragCent / 100).toFixed(2)}`, "", "", t.zweck.trim().slice(0, 140)].join("\n");
}

export function girocodePng(t: Ueberweisung, width = 600): Promise<Buffer> {
  return QRCode.toBuffer(epcPayload(t), { type: "png", errorCorrectionLevel: "M", margin: 2, width });
}
