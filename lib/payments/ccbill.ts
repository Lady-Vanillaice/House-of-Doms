import { createHash, timingSafeEqual } from "node:crypto";

// CCBill-Anbindung (FlexForms mit Dynamic Pricing + Webhooks).
// Aktiv erst, wenn alle Variablen in Vercel gesetzt sind. Anleitung: docs/ccbill.md
//
//   CCBILL_ACCOUNT_NUMBER   Kontonummer (clientAccnum, 6 Ziffern)
//   CCBILL_SUBACCOUNT       Unterkonto (clientSubacc, 4 Ziffern, z. B. 0000)
//   CCBILL_FLEXFORM_ID      ID des FlexForms-Bezahlformulars
//   CCBILL_SALT             Encryption Key / Salt für Dynamic Pricing
//   CCBILL_WEBHOOK_TOKEN    selbst gewählte, lange Zufallszeichenkette (Teil der Webhook-URL)
// optional:
//   CCBILL_ALLOW_ANY_IP=1   IP-Prüfung der Webhooks abschalten (nur zum Testen)

export const CCBILL_PASSTHROUGH = "hodPaymentId";
const EUR_CODE = "978";

export type CcbillConfig = {
  accountNumber: string;
  subaccount: string;
  flexformId: string;
  salt: string;
  webhookToken: string;
};

export function ccbillConfig(): CcbillConfig | null {
  const accountNumber = process.env.CCBILL_ACCOUNT_NUMBER?.trim();
  const subaccount = process.env.CCBILL_SUBACCOUNT?.trim();
  const flexformId = process.env.CCBILL_FLEXFORM_ID?.trim();
  const salt = process.env.CCBILL_SALT?.trim();
  const webhookToken = process.env.CCBILL_WEBHOOK_TOKEN?.trim();
  if (!accountNumber || !subaccount || !flexformId || !salt || !webhookToken) return null;
  return { accountNumber, subaccount, flexformId, salt, webhookToken };
}

const md5 = (s: string) => createHash("md5").update(s).digest("hex");
export const centsToPrice = (cents: number) => (cents / 100).toFixed(2);

export type FlexFormInput = {
  paymentId: string;
  amountCents: number;
  /** Laufzeit in Tagen; bei Einmalzahlungen nur die formale Zugangsdauer bei CCBill. */
  initialPeriodDays: number;
  /** Gesetzt = Abo mit automatischer Verlängerung alle recurringDays Tage. */
  recurringDays?: number | null;
};

/** Baut die Bezahl-URL mit dynamischem Preis. Der Preis ist per formDigest gegen Manipulation geschützt. */
export function buildFlexFormUrl(cfg: CcbillConfig, input: FlexFormInput) {
  const price = centsToPrice(input.amountCents);
  const period = String(input.initialPeriodDays);
  const params = new URLSearchParams({
    clientAccnum: cfg.accountNumber,
    clientSubacc: cfg.subaccount,
    initialPrice: price,
    initialPeriod: period,
    currencyCode: EUR_CODE,
  });
  if (input.recurringDays) {
    const rPeriod = String(input.recurringDays);
    const numRebills = "99";
    params.set("recurringPrice", price);
    params.set("recurringPeriod", rPeriod);
    params.set("numRebills", numRebills);
    params.set("formDigest", md5(price + period + price + rPeriod + numRebills + EUR_CODE + cfg.salt));
  } else {
    params.set("formDigest", md5(price + period + EUR_CODE + cfg.salt));
  }
  params.set(CCBILL_PASSTHROUGH, input.paymentId);
  return `https://api.ccbill.com/wap-frontflex/flexforms/${encodeURIComponent(cfg.flexformId)}?${params.toString()}`;
}

/** CCBill bestätigt erfolgreiche Verkäufe mit md5(subscriptionId + "1" + Salt). */
export function validSaleDigest(cfg: CcbillConfig, subscriptionId: string, digest: string | undefined) {
  if (!digest) return false;
  const expected = Buffer.from(md5(subscriptionId + "1" + cfg.salt));
  const given = Buffer.from(digest.trim().toLowerCase());
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function tokenMatches(cfg: CcbillConfig, token: string) {
  const a = Buffer.from(cfg.webhookToken);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Offizielle Absender-Netze der CCBill-Webhooks.
const CCBILL_NETS = ["64.38.212.", "64.38.215.", "64.38.240.", "64.38.241."];

export function requestIp(request: Request) {
  const fwd = request.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : request.headers.get("x-real-ip") || "").trim();
}

export function ipAllowed(ip: string) {
  if (process.env.CCBILL_ALLOW_ANY_IP === "1") return true;
  return CCBILL_NETS.some((net) => {
    if (!ip.startsWith(net)) return false;
    const last = Number(ip.slice(net.length));
    return Number.isInteger(last) && last >= 1 && last <= 254;
  });
}

export type CcbillEvent = {
  type: string;
  fields: Record<string, string>;
};

/** Liest den Webhook (Form-Daten oder JSON). Der Ereignistyp steht in der Query (eventType). */
export async function parseWebhook(request: Request): Promise<CcbillEvent> {
  const url = new URL(request.url);
  const type = url.searchParams.get("eventType") || "";
  const raw = await request.text();
  const fields: Record<string, string> = {};
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("json") || raw.trim().startsWith("{")) {
    const data = JSON.parse(raw) as Record<string, unknown>;
    for (const [k, v] of Object.entries(data)) if (v !== null && v !== undefined) fields[k] = String(v);
  } else {
    for (const [k, v] of new URLSearchParams(raw)) fields[k] = v;
  }
  return { type, fields };
}

export function passthroughPaymentId(fields: Record<string, string>) {
  return fields[`X-${CCBILL_PASSTHROUGH}`] || fields[CCBILL_PASSTHROUGH] || fields[`x-${CCBILL_PASSTHROUGH}`] || "";
}

export function priceToCents(value: string | undefined) {
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** CCBill-Datum (z. B. "2027-01-14" oder "2027-01-14 10:00:00") → ISO, sonst null. */
export function parseCcbillDate(value: string | undefined) {
  if (!value) return null;
  const d = new Date(value.includes("T") || value.length <= 10 ? value : value.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Nur diese Felder landen im Protokoll – keine Karten- oder Adressdaten.
const LOG_FIELDS = [
  "subscriptionId", "transactionId", "timestamp", "billedInitialPrice", "billedRecurringPrice", "billedCurrencyCode",
  "subscriptionInitialPrice", "subscriptionCurrencyCode", "accountingInitialPrice", "accountingCurrencyCode",
  "initialPeriod", "recurringPeriod", "nextRenewalDate", "renewalDate", "failureCode", "failureReason", "reason",
  "amount", "currencyCode", "paymentType", "flexId", "threeDSecure",
];

export function safeLogPayload(fields: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const k of LOG_FIELDS) if (fields[k] !== undefined) out[k] = fields[k].slice(0, 200);
  const pid = passthroughPaymentId(fields);
  if (pid) out.paymentId = pid.slice(0, 64);
  return out;
}

export const EVENT_MAP: Record<string, string> = {
  NewSaleSuccess: "sale_success",
  NewSaleFailure: "sale_failure",
  RenewalSuccess: "renewal_success",
  RenewalFailure: "renewal_failure",
  Cancellation: "cancellation",
  Expiration: "expiration",
  Refund: "refund",
  Void: "refund",
  Return: "refund",
  Chargeback: "chargeback",
};
