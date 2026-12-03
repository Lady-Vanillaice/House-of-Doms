import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { parsePersonaEvent, verifyPersonaSignature } from "../../../../lib/age-verification/persona";

const STATUS_BY_EVENT: Record<string, "approved" | "declined" | "failed" | "pending"> = {
  "inquiry.approved": "approved",
  "inquiry.declined": "declined",
  "inquiry.failed": "failed",
  "inquiry.completed": "pending",
  "inquiry.marked-for-review": "pending",
};

/** Persona meldet hier das Ergebnis. Nur dieser Weg setzt den Altersstatus. */
export async function POST(request: Request) {
  const secret = process.env.PERSONA_WEBHOOK_SECRET;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !url || !serviceKey) return NextResponse.json({ error: "Nicht eingerichtet." }, { status: 503 });

  const raw = await request.text();
  if (!verifyPersonaSignature(request.headers.get("persona-signature"), raw, secret)) {
    return NextResponse.json({ error: "Ungültige Signatur." }, { status: 401 });
  }

  let event;
  try {
    event = parsePersonaEvent(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: "Ungültiger Inhalt." }, { status: 400 });
  }
  const status = event ? STATUS_BY_EVENT[event.name] : undefined;
  // Unbekannte Events bestätigen, damit Persona sie nicht erneut sendet.
  if (!event || !status || !event.referenceId) return NextResponse.json({ ok: true });

  const admin = createAdminClient(url, serviceKey, { auth: { persistSession: false } });

  // Eine einmal bestätigte Volljährigkeit wird durch spätere Events (z. B. eine neue, abgebrochene Prüfung) nicht überschrieben.
  const { data: existing } = await admin
    .from("age_verifications")
    .select("status")
    .eq("user_id", event.referenceId)
    .maybeSingle();
  if (existing?.status === "approved" && status !== "approved") return NextResponse.json({ ok: true });

  const { error } = await admin.from("age_verifications").upsert({
    user_id: event.referenceId,
    provider: "persona",
    inquiry_id: event.inquiryId,
    status,
    verified_at: status === "approved" ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: "Speichern fehlgeschlagen." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
