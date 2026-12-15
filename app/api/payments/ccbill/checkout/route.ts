import { NextResponse } from "next/server";
import { buildFlexFormUrl, ccbillConfig } from "../../../../../lib/payments/ccbill";
import { adminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

export const dynamic = "force-dynamic";

type Kind = "subscription" | "media" | "booking_deposit";
const INTERVAL_DAYS: Record<string, number | null> = { month: 30, quarter: 90, year: 365, one_time: null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const eur = (c: number) => (c / 100).toFixed(2).replace(".", ",") + " €";

type Prepared = { amountCents: number; creatorId: string | null; description: string; recurringDays: number | null };

/**
 * Startet eine Online-Zahlung. Betrag und Empfängerin werden immer serverseitig aus der
 * Datenbank gelesen, nie aus der Anfrage übernommen.
 */
export async function POST(request: Request) {
  const cfg = ccbillConfig();
  const admin = adminClient();
  if (!cfg || !admin) {
    return NextResponse.json({ error: "Online-Zahlung ist noch nicht eingerichtet.", manual: true }, { status: 503 });
  }

  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Bitte zuerst anmelden." }, { status: 401 });
  const userId = auth.user.id;

  let body: { kind?: string; id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }
  const kind = body.kind as Kind;
  const id = String(body.id || "");
  if (!["subscription", "media", "booking_deposit"].includes(kind) || !UUID.test(id)) {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }

  let prepared: Prepared | null = null;

  if (kind === "subscription") {
    const { data: sub } = await admin
      .from("house_subscriptions")
      .select("id, status, subscriber_id, house_id, plan:subscription_plans(name, price_cents, billing_interval), house:houses(owner_id)")
      .eq("id", id)
      .maybeSingle();
    const plan = (sub as any)?.plan;
    if (!sub || sub.subscriber_id !== userId || !["pending_payment", "past_due", "expired"].includes(sub.status) || !plan) {
      return NextResponse.json({ error: "Dieses Abo kann gerade nicht bezahlt werden." }, { status: 404 });
    }
    const days = INTERVAL_DAYS[plan.billing_interval] ?? null;
    prepared = {
      amountCents: plan.price_cents,
      creatorId: (sub as any).house?.owner_id ?? null,
      description: `Abo „${plan.name}“ · ${eur(plan.price_cents)}`,
      recurringDays: days,
    };
  } else if (kind === "media") {
    const { data: p } = await admin
      .from("creator_media_purchases")
      .select("id, status, buyer_id, price_cents, media:creator_media(title, owner_id)")
      .eq("id", id)
      .maybeSingle();
    if (!p || p.buyer_id !== userId || p.status !== "pending_payment") {
      return NextResponse.json({ error: "Dieser Kauf kann gerade nicht bezahlt werden." }, { status: 404 });
    }
    prepared = {
      amountCents: p.price_cents,
      creatorId: (p as any).media?.owner_id ?? null,
      description: `Inhalt „${(p as any).media?.title || "Pay-per-View"}“ · ${eur(p.price_cents)}`,
      recurringDays: null,
    };
  } else {
    const { data: b } = await admin
      .from("slot_bookings")
      .select("id, requester_id, creator_id, status, deposit_status, deposit_cents, event_date")
      .eq("id", id)
      .maybeSingle();
    if (
      !b || b.requester_id !== userId || b.deposit_status !== "open" || !(b.deposit_cents > 0) ||
      !["requested", "waiting_deposit", "confirmed"].includes(b.status)
    ) {
      return NextResponse.json({ error: "Für diese Buchung ist keine Anzahlung offen." }, { status: 404 });
    }
    prepared = {
      amountCents: b.deposit_cents,
      creatorId: b.creator_id,
      description: `Anzahlung Session ${b.event_date ?? ""} · ${eur(b.deposit_cents)}`.replace("  ", " "),
      recurringDays: null,
    };
  }

  if (!prepared || !(prepared.amountCents > 0)) {
    return NextResponse.json({ error: "Kein zahlbarer Betrag." }, { status: 400 });
  }

  const { data: checkout, error } = await admin
    .from("payment_checkouts")
    .insert({
      user_id: userId,
      creator_id: prepared.creatorId,
      kind,
      reference_id: id,
      description: prepared.description,
      amount_cents: prepared.amountCents,
      recurring_days: prepared.recurringDays,
    })
    .select("id")
    .single();
  if (error || !checkout) return NextResponse.json({ error: "Zahlung konnte nicht vorbereitet werden." }, { status: 500 });

  const url = buildFlexFormUrl(cfg, {
    paymentId: checkout.id,
    amountCents: prepared.amountCents,
    initialPeriodDays: prepared.recurringDays ?? 30,
    recurringDays: prepared.recurringDays,
  });
  return NextResponse.json({ url });
}
