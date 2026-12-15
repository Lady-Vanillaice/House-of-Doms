// Zahlungsanbieter: CCBill ist angebunden (lib/payments/ccbill.ts, docs/ccbill.md).
// Solange CCBill nicht eingerichtet ist, gilt der manuelle Weg unten.
//
// Heute laufen Anzahlung und Restzahlung manuell: Die Domina hinterlegt in den
// Buchungseinstellungen ihre Zahlungshinweise (z. B. PayPal oder Überweisung) und
// markiert den Zahlungseingang selbst (RPC creator_update_booking, Aktionen
// "deposit_paid" und "rest_paid").
//
// Sobald ein Anbieter gewählt ist, bekommt er hier eine Implementierung von
// PaymentProvider. Die Buchung hat dafür bereits die Spalten payment_provider und
// payment_reference. Der Ablauf wäre dann:
//   1. createDepositCheckout() erzeugt eine Bezahlseite und speichert die Referenz.
//   2. Der Webhook des Anbieters ruft serverseitig dieselbe Logik wie "deposit_paid" auf.

export type DepositCheckoutInput = {
  bookingId: string;
  amountCents: number;
  currency: "EUR";
  description: string;
  returnUrl: string;
};

export type DepositCheckoutResult =
  | { kind: "redirect"; url: string; reference: string }
  | { kind: "instructions"; text: string };

export interface PaymentProvider {
  id: string;
  label: string;
  createDepositCheckout(input: DepositCheckoutInput): Promise<DepositCheckoutResult>;
}

/** Manuelle Zahlung: zeigt nur die Hinweise der Domina an, der Eingang wird von Hand bestätigt. */
export function manualProvider(instructions: string): PaymentProvider {
  return {
    id: "manual",
    label: "Manuell (PayPal / Überweisung)",
    async createDepositCheckout() {
      return { kind: "instructions", text: instructions.trim() || "Das Member of the House schickt dir die Zahlungsdetails." };
    },
  };
}
