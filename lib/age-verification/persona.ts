import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Persona-Altersverifikation (Hosted Flow + Webhook).
 * Benötigte Umgebungsvariablen in Vercel:
 *  - PERSONA_TEMPLATE_ID      (itmpl_…, Vorlage für Altersprüfung)
 *  - PERSONA_ENVIRONMENT_ID   (env_…, Sandbox oder Production)
 *  - PERSONA_WEBHOOK_SECRET   (aus Persona: Integration > Webhooks)
 */
export function personaConfig() {
  const templateId = process.env.PERSONA_TEMPLATE_ID;
  const environmentId = process.env.PERSONA_ENVIRONMENT_ID;
  return templateId && environmentId ? { templateId, environmentId } : null;
}

export function personaHostedFlowUrl(opts: { templateId: string; environmentId: string; userId: string; redirectUri: string }) {
  const url = new URL("https://inquiry.withpersona.com/verify");
  url.searchParams.set("inquiry-template-id", opts.templateId);
  url.searchParams.set("environment-id", opts.environmentId);
  url.searchParams.set("reference-id", opts.userId);
  url.searchParams.set("redirect-uri", opts.redirectUri);
  url.searchParams.set("language", "de");
  url.searchParams.set("style-variant", "dark");
  return url.toString();
}

/** Maximale Abweichung des Webhook-Zeitstempels (Schutz gegen Wiederholung alter Anfragen). */
const TOLERANCE_SECONDS = 300;

/**
 * Prüft den Header „Persona-Signature“ (Format „t=<unix>,v1=<hex>“, bei Secret-Rotation mehrere
 * durch Leerzeichen getrennt). Signiert wird „<t>.<roher Body>“ per HMAC-SHA256.
 */
export function verifyPersonaSignature(header: string | null, rawBody: string, secret: string, now = Date.now()) {
  if (!header) return false;
  for (const part of header.trim().split(/\s+/)) {
    const fields = Object.fromEntries(
      part.split(",").map((kv) => {
        const i = kv.indexOf("=");
        return [kv.slice(0, i), kv.slice(i + 1)];
      }),
    );
    const t = fields.t;
    const v1 = fields.v1;
    if (!t || !v1) continue;
    if (Math.abs(now / 1000 - Number(t)) > TOLERANCE_SECONDS) continue;
    const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(v1, "hex");
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}

export type PersonaInquiryEvent = {
  name: string;
  inquiryId: string;
  status: string;
  referenceId: string | null;
  /** ID der Inquiry-Vorlage (itmpl_…), aus der die Prüfung stammt. */
  templateId: string | null;
};

export function parsePersonaEvent(body: unknown): PersonaInquiryEvent | null {
  const attrs = (body as { data?: { attributes?: Record<string, unknown> } })?.data?.attributes;
  const inquiry = (attrs?.payload as {
    data?: { id?: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id?: string } | null }> };
  } | undefined)?.data;
  if (!attrs || typeof attrs.name !== "string" || !inquiry?.id) return null;
  return {
    name: attrs.name,
    inquiryId: inquiry.id,
    status: String(inquiry.attributes?.status ?? ""),
    referenceId: (inquiry.attributes?.["reference-id"] as string | null | undefined) ?? null,
    templateId: inquiry.relationships?.["inquiry-template"]?.data?.id ?? null,
  };
}
