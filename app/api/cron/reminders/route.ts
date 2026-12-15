import { createClient } from "@supabase/supabase-js";
import { syncFaelligeNews } from "../../../../lib/neuigkeiten/agentur";

/**
 * Erinnerungen und E-Mails (wie bei Lady Vanillaice).
 * - In-App-Erinnerungen laufen in der Datenbank alle 15 Min. (pg_cron). Diese Route ruft sie zusätzlich auf.
 * - E-Mails aus public.email_outbox gehen über Resend raus, sobald RESEND_API_KEY und EMAIL_FROM gesetzt sind.
 *   Ohne E-Mail-Dienst bleiben sie liegen und werden nach 2 Tagen verworfen, damit später keine alten Mails rausgehen.
 * Aufruf: GET mit „Authorization: Bearer $CRON_SECRET“ (Vercel Cron setzt das automatisch).
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return Response.json({ ok: false, error: "Supabase nicht konfiguriert" }, { status: 500 });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: reminders, error: remErr } = await db.rpc("run_booking_reminders");
  // Nachfass-Mails an Gäste ohne Buchung (Migration 065); läuft zusätzlich per pg_cron.
  const { data: followUps } = await db.rpc("run_follow_up_mails");
  // Geplante Neuigkeiten mit „auch bei der Agentur“, die inzwischen sichtbar sind, zur Agentur bringen.
  const newsSynced = await syncFaelligeNews(db).catch(() => 0);

  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const site = process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin;
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  const cutoff = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const { data: old } = await db.from("email_outbox").update({ status: "skipped", error: "zu alt" }).eq("status", "pending").lt("created_at", cutoff).select("id");
  skipped += old?.length ?? 0;

  if (resendKey && from) {
    const { data: rows } = await db.from("email_outbox").select("id,recipient_id,to_email,subject,body_text,link,attempts").eq("status", "pending").order("created_at").limit(50);
    for (const row of rows ?? []) {
      let to = row.to_email as string | null;
      if (!to && row.recipient_id) {
        const { data } = await db.auth.admin.getUserById(row.recipient_id);
        to = data?.user?.email ?? null;
      }
      if (!to) {
        await db.from("email_outbox").update({ status: "skipped", error: "keine E-Mail-Adresse" }).eq("id", row.id);
        skipped++;
        continue;
      }
      const link = row.link ? `${site}${row.link}` : site;
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${resendKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to, subject: `${row.subject} — House of Doms`, text: `${row.body_text}\n\n${link}\n\nHouse of Doms` }),
      });
      if (res.ok) {
        await db.from("email_outbox").update({ status: "sent", sent_at: new Date().toISOString(), attempts: row.attempts + 1 }).eq("id", row.id);
        sent++;
      } else {
        const text = (await res.text()).slice(0, 300);
        await db.from("email_outbox").update({ status: row.attempts >= 2 ? "failed" : "pending", attempts: row.attempts + 1, error: text }).eq("id", row.id);
        failed++;
      }
    }
  }

  return Response.json({ ok: !remErr, reminders, followUps, newsSynced, reminderError: remErr?.message ?? null, emails: { configured: Boolean(resendKey && from), sent, failed, skipped } });
}
