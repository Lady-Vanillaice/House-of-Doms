import { rechnungLaden } from "../../../../../lib/rechnung/laden";
import { girocodePng } from "../../../../../lib/rechnung/girocode";

// GiroCode als PNG (zum Scannen oder für die Foto-Überweisung in der Banking-App).
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await rechnungLaden(token);
  if (!r) return new Response("Nicht gefunden", { status: 404 });
  try {
    const png = await girocodePng({ empfaenger: r.account_holder, iban: r.iban, bic: r.bic, betragCent: r.total_cents, zweck: r.invoice_no }, 800);
    return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="Ueberweisung-${r.invoice_no.replace(/[^A-Za-z0-9-]/g, "")}.png"` } });
  } catch { return new Response("Ungültige Bankverbindung", { status: 422 }); }
}
