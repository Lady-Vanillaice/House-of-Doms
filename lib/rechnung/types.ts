export type Position = { text: string; qty: number; price_cents: number };
export type OeffentlicheRechnung = {
  invoice_no: string; recipient_name: string; recipient_address: string; issue_date: string; service_date: string | null; due_date: string | null;
  items: Position[]; vat_rate: number; net_cents: number; vat_cents: number; total_cents: number; note: string; status: string;
  sender_name: string; sender_address: string; sender_email: string; tax_number: string; vat_mode: string;
  account_holder: string; iban: string; bic: string; footer: string;
};
export const eur = (c: number) => (c / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
export const datum = (d: string | null) => (d ? new Date(d + (d.length === 10 ? "T12:00:00" : "")).toLocaleDateString("de-DE") : "");
export const ibanSchoen = (i: string) => i.replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
