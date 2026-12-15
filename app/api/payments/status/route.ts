import { NextResponse } from "next/server";
import { ccbillConfig } from "../../../../lib/payments/ccbill";
import { adminClient } from "../../../../lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Sagt der Oberfläche nur, ob Online-Zahlung aktiv ist. Keine Geheimnisse. */
export async function GET() {
  const enabled = Boolean(ccbillConfig() && adminClient());
  return NextResponse.json({ enabled, provider: enabled ? "ccbill" : "manual" });
}
