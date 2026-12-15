import { NextResponse } from "next/server";
import {
  EVENT_MAP,
  ccbillConfig,
  ipAllowed,
  parseCcbillDate,
  parseWebhook,
  passthroughPaymentId,
  priceToCents,
  requestIp,
  safeLogPayload,
  tokenMatches,
  validSaleDigest,
} from "../../../../../../lib/payments/ccbill";
import { adminClient } from "../../../../../../lib/supabase/admin";

export const dynamic = "force-dynamic";

const ok = () => new NextResponse("OK", { status: 200 });

/**
 * CCBill meldet hier Verkäufe, Verlängerungen, Kündigungen, Erstattungen und Chargebacks.
 * Schutz: geheimes Token in der URL, Absender-IP von CCBill, Prüfsumme und Betrag beim Verkauf.
 */
export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  const cfg = ccbillConfig();
  const admin = adminClient();
  if (!cfg || !admin) return NextResponse.json({ error: "Nicht eingerichtet." }, { status: 503 });

  const { token } = await ctx.params;
  if (!tokenMatches(cfg, token)) return NextResponse.json({ error: "Nicht gefunden." }, { status: 404 });
  if (!ipAllowed(requestIp(request))) return NextResponse.json({ error: "Nicht erlaubt." }, { status: 403 });

  let event;
  try {
    event = await parseWebhook(request);
  } catch {
    return NextResponse.json({ error: "Ungültiger Inhalt." }, { status: 400 });
  }
  const f = event.fields;
  const action = EVENT_MAP[event.type];
  const subscriptionId = f.subscriptionId || null;
  const transactionId = f.transactionId || null;
  const payload = safeLogPayload(f);

  async function log(result: string, checkoutId: string | null, amountCents: number | null = null) {
    return admin!.from("payment_events").insert({
      provider: "ccbill",
      event_type: event!.type || "unknown",
      provider_subscription_id: subscriptionId,
      provider_transaction_id: transactionId,
      checkout_id: checkoutId,
      amount_cents: amountCents,
      result,
      payload,
    });
  }

  // Unbekannte oder für uns unwichtige Ereignisse nur protokollieren und bestätigen.
  if (!action) {
    await log("ignored", null);
    return ok();
  }

  // Checkout finden: beim Verkauf über unser Durchreichfeld, danach über die CCBill-Abo-ID.
  let checkout: { id: string; amount_cents: number; status: string } | null = null;
  if (action === "sale_success" || action === "sale_failure") {
    const pid = passthroughPaymentId(f);
    if (pid) {
      const { data } = await admin.from("payment_checkouts").select("id, amount_cents, status").eq("id", pid).maybeSingle();
      checkout = data;
    }
  }
  if (!checkout && subscriptionId) {
    const { data } = await admin
      .from("payment_checkouts")
      .select("id, amount_cents, status")
      .eq("provider", "ccbill")
      .eq("provider_subscription_id", subscriptionId)
      .maybeSingle();
    checkout = data;
  }
  if (!checkout) {
    await log("unknown_checkout", null);
    return ok();
  }

  let amountCents: number | null = null;
  if (action === "sale_success") {
    if (!subscriptionId || !validSaleDigest(cfg, subscriptionId, f.dynamicPricingValidationDigest)) {
      await log("digest_mismatch", checkout.id);
      return ok();
    }
    amountCents = priceToCents(f.subscriptionInitialPrice || f.billedInitialPrice);
    const currency = f.subscriptionCurrencyCode || f.billedCurrencyCode;
    if (amountCents !== checkout.amount_cents || (currency && currency !== "978")) {
      await log("amount_mismatch", checkout.id, amountCents);
      return ok();
    }
  }

  // Doppelte Zustellung derselben Transaktion abfangen.
  const { error: logError } = await log("received", checkout.id, amountCents);
  if (logError) {
    if (logError.code === "23505") return ok();
    return NextResponse.json({ error: "Protokoll fehlgeschlagen." }, { status: 500 });
  }

  const { data: result, error } = await admin.rpc("payment_apply", {
    p_checkout_id: checkout.id,
    p_event: action,
    p_subscription_id: subscriptionId,
    p_transaction_id: transactionId,
    p_next_renewal: parseCcbillDate(f.nextRenewalDate || f.renewalDate),
    p_reason: f.failureReason || f.reason || null,
  });
  if (error) {
    // Protokolleintrag wieder entfernen, damit CCBill es erneut senden kann.
    if (transactionId) {
      await admin.from("payment_events").delete()
        .eq("provider", "ccbill").eq("event_type", event.type).eq("provider_transaction_id", transactionId);
    }
    return NextResponse.json({ error: "Verarbeitung fehlgeschlagen." }, { status: 500 });
  }
  if (transactionId) {
    await admin.from("payment_events").update({ result: String(result) })
      .eq("provider", "ccbill").eq("event_type", event.type).eq("provider_transaction_id", transactionId);
  }
  return ok();
}
