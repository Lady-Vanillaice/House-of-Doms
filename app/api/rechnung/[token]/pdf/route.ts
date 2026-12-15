import { rechnungLaden } from "../../../../../lib/rechnung/laden";
import { rechnungPdf } from "../../../../../lib/rechnung/pdf";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await rechnungLaden(token);
  if (!r) return new Response("Rechnung nicht gefunden", { status: 404 });
  const pdf = await rechnungPdf(r);
  return new Response(new Uint8Array(pdf), { headers: {
    "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
    "Content-Disposition": `inline; filename="Rechnung-${r.invoice_no.replace(/[^A-Za-z0-9-]/g, "")}.pdf"`,
  } });
}
