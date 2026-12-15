import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { rechnungLaden } from "../../../lib/rechnung/laden";
import { datum, eur, ibanSchoen } from "../../../lib/rechnung/types";
import "../../rechnungen/rechnungen.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rechnung", robots: { index: false, follow: false } };

export default async function RechnungOeffentlich({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await rechnungLaden(token);
  if (!r) notFound();
  return <main className="rgPage"><header><span>RECHNUNG VON {r.sender_name.toUpperCase()}</span><h1>{eur(r.total_cents)}</h1><p>Rechnung {r.invoice_no} vom {datum(r.issue_date)}{r.due_date ? `, zahlbar bis ${datum(r.due_date)}` : ""}.</p></header>
    {r.status === "bezahlt" && <p className="rgMsg">Diese Rechnung ist bezahlt. Danke!</p>}
    {r.status === "storniert" && <p className="rgMsg">Diese Rechnung wurde storniert.</p>}
    {r.status === "offen" && <section className="rgBox rgPay">
      <div><h2>Mit der Banking-App bezahlen</h2><p style={{ color: "#b8aea1", lineHeight: 1.6, margin: 0 }}>Öffne deine Banking-App, wähle „Scan“ oder „Foto-Überweisung“ und scanne den Code. Empfänger, Betrag und Verwendungszweck sind schon ausgefüllt.</p>
        <p style={{ lineHeight: 1.8, margin: "14px 0 0" }}><small style={{ color: "#a99b89" }}>Empfänger</small> {r.account_holder}<br /><small style={{ color: "#a99b89" }}>IBAN</small> {ibanSchoen(r.iban)}{r.bic ? <><br /><small style={{ color: "#a99b89" }}>BIC</small> {r.bic}</> : null}<br /><small style={{ color: "#a99b89" }}>Verwendungszweck</small> {r.invoice_no}</p></div>
      <img src={`/api/rechnung/${token}/girocode`} alt="QR-Code für die Überweisung" style={{ width: 220, height: 220, background: "#fff", padding: 8, boxSizing: "border-box" }} />
    </section>}
    <section className="rgBox"><h2>Leistungen</h2>
      {r.items.map((it, i) => <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span>{it.qty !== 1 ? `${String(it.qty).replace(".", ",")} × ` : ""}{it.text}</span><span>{eur(Math.round(it.qty * it.price_cents))}</span></div>)}
      {r.vat_rate > 0 && <small style={{ color: "#a99b89" }}>Enthält {String(r.vat_rate).replace(".", ",")} % USt. ({eur(r.vat_cents)})</small>}
      <div className="rgSum"><span>Gesamt</span><span>{eur(r.total_cents)}</span></div>
      <div className="rgBtns"><a className="rgPrimary" href={`/api/rechnung/${token}/pdf`} target="_blank" rel="noreferrer">Rechnung als PDF</a></div>
    </section></main>;
}
