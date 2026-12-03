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
  // Nur Ergebnisse aus unserer Altersprüfungs-Vorlage zählen, nicht aus anderen Vorlagen im selben Persona-Konto.
  if (event.templateId !== process.env.PERSONA_TEMPLATE_ID) return NextResponse.json({ ok: true });

  const admin = createAdminClient(url, serviceKey, { auth: { persistSession: false } });

  const now = new Date().toISOString();
  const row = { user_id: event.referenceId, provider: "persona", inquiry_id: event.inquiryId, status, updated_at: now };
  let error;
  if (status === "approved") {
    ({ error } = await admin.from("age_verifications").upsert({ ...row, verified_at: now }));
  } else {
    // Eine bestätigte Volljährigkeit darf durch spätere oder parallel eintreffende Events nie zurückgesetzt werden.
    // Darum: anlegen, falls noch nicht vorhanden, und nur dann ändern, wenn der Status noch nicht „approved“ ist.
    ({ error } = await admin.from("age_verifications").upsert({ ...row, verified_at: null }, { ignoreDuplicates: true }));
    if (!error) {
      ({ error } = await admin
        .from("age_verifications")
        .update({ inquiry_id: event.inquiryId, status, updated_at: now, verified_at: null })
        .eq("user_id", event.referenceId)
        .neq("status", "approved"));
    }
  }
  if (error) return NextResponse.json({ error: "Speichern fehlgeschlagen." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
