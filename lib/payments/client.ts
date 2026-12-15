"use client";

export type PaymentKind = "subscription" | "media" | "booking_deposit";

/**
 * Startet die Online-Zahlung und leitet zu CCBill weiter.
 * Ergebnis "manual": Online-Zahlung ist noch nicht eingerichtet, es bleibt bei der manuellen Zahlung.
 */
export async function startOnlinePayment(kind: PaymentKind, id: string): Promise<{ status: "redirect" | "manual" | "error"; message?: string }> {
  try {
    const res = await fetch("/api/payments/ccbill/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, id }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) {
      window.location.href = data.url;
      return { status: "redirect" };
    }
    if (res.status === 503 && data.manual) return { status: "manual" };
    return { status: "error", message: data.error || "Zahlung konnte nicht gestartet werden." };
  } catch {
    return { status: "error", message: "Zahlung konnte nicht gestartet werden." };
  }
}

let cached: Promise<boolean> | null = null;
/** Ob Online-Zahlung aktiv ist (einmal pro Seitenaufruf abgefragt). */
export function onlinePaymentEnabled(): Promise<boolean> {
  cached ??= fetch("/api/payments/status")
    .then((r) => r.json())
    .then((d) => Boolean(d.enabled))
    .catch(() => false);
  return cached;
}
