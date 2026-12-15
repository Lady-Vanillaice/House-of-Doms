import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Push-Nachrichten (Web Push mit VAPID), wie bei Lady Vanillaice.
 * Die Schlüssel werden beim ersten Bedarf erzeugt und nur in public.private_settings gespeichert
 * (für niemanden außer service_role lesbar). Es ist keine Vercel-Variable nötig.
 */
export type PushPayload = { title: string; body?: string; url?: string; tag?: string };
type Keys = { publicKey: string; privateKey: string };

const SUBJECT = "https://www.house-of-doms.com";
let cached: Keys | null = null;

async function readSetting(db: SupabaseClient, key: string) {
  const { data } = await db.from("private_settings").select("value").eq("key", key).maybeSingle();
  return (data?.value as string | undefined) ?? null;
}

export async function getVapidKeys(db: SupabaseClient): Promise<Keys> {
  if (cached) return cached;
  let publicKey = await readSetting(db, "vapid_public_key");
  let privateKey = await readSetting(db, "vapid_private_key");
  if (!publicKey || !privateKey) {
    const fresh = generateVAPIDKeys();
    // Beide in einem Schritt anlegen; bei gleichzeitigem Anlegen gewinnt der erste, danach neu lesen.
    await db.from("private_settings").upsert(
      [
        { key: "vapid_public_key", value: fresh.publicKey },
        { key: "vapid_private_key", value: fresh.privateKey },
      ],
      { onConflict: "key", ignoreDuplicates: true },
    );
    publicKey = await readSetting(db, "vapid_public_key");
    privateKey = await readSetting(db, "vapid_private_key");
    if (!publicKey || !privateKey) throw new Error("Push-Schlüssel konnten nicht gespeichert werden.");
  }
  cached = { publicKey, privateKey };
  return cached;
}

/** Schickt eine Push-Nachricht an alle Geräte einer Person. Abgelaufene Geräte werden entfernt. */
export async function sendPushToUser(db: SupabaseClient, userId: string, payload: PushPayload) {
  const keys = await getVapidKeys(db);
  const { data: subs } = await db.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", userId);
  const body = JSON.stringify({
    title: payload.title.slice(0, 120),
    body: (payload.body ?? "").slice(0, 300),
    url: payload.url && payload.url.startsWith("/") ? payload.url : "/benachrichtigungen",
    tag: payload.tag,
  });
  let sent = 0;
  let removed = 0;
  let failed = 0;
  for (const s of subs ?? []) {
    try {
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
        TTL: 86400,
        urgency: "high",
        vapidDetails: { subject: SUBJECT, publicKey: keys.publicKey, privateKey: keys.privateKey },
      });
      sent++;
      await db.from("push_subscriptions").update({ last_success_at: new Date().toISOString() }).eq("endpoint", s.endpoint);
    } catch (e) {
      const code = e instanceof WebPushError ? e.statusCode : 0;
      if (code === 404 || code === 410 || code === 403) {
        await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        removed++;
      } else {
        failed++;
        console.error("push failed", code, e instanceof Error ? e.message : e);
      }
    }
  }
  return { devices: subs?.length ?? 0, sent, removed, failed };
}
