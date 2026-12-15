import { createClient } from "../../../../lib/supabase/server";
import { adminClient } from "../../../../lib/supabase/admin";
import { sendPushToUser } from "../../../../lib/push/server";

export const dynamic = "force-dynamic";

/** Test-Push an alle eigenen Geräte. */
export async function POST() {
  const s = await createClient();
  const { data } = await s.auth.getUser();
  if (!data.user) return Response.json({ error: "Bitte zuerst anmelden." }, { status: 401 });
  const db = adminClient();
  if (!db) return Response.json({ error: "Push ist auf dem Server noch nicht eingerichtet." }, { status: 503 });
  const result = await sendPushToUser(db, data.user.id, {
    title: "House of Doms",
    body: "Test-Push: So sehen deine Benachrichtigungen aus.",
    url: "/benachrichtigungen/einstellungen",
    tag: "push-test",
  });
  if (!result.devices) return Response.json({ error: "Auf diesem Konto ist noch kein Gerät angemeldet." }, { status: 400 });
  return Response.json({ ok: true, ...result });
}
