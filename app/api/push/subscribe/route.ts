import { createClient } from "../../../../lib/supabase/server";

export const dynamic = "force-dynamic";

type Body = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

/** Gerät für Push anmelden (POST) oder abmelden (DELETE). Nur für angemeldete Personen. */
export async function POST(request: Request) {
  const s = await createClient();
  const { data } = await s.auth.getUser();
  if (!data.user) return Response.json({ error: "Bitte zuerst anmelden." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as Body;
  if (!b.endpoint || !b.keys?.p256dh || !b.keys?.auth) return Response.json({ error: "Ungültiges Gerät." }, { status: 400 });
  const { error } = await s.rpc("register_push_subscription", {
    p_endpoint: b.endpoint,
    p_p256dh: b.keys.p256dh,
    p_auth: b.keys.auth,
    p_user_agent: request.headers.get("user-agent")?.slice(0, 400) ?? null,
  });
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const s = await createClient();
  const { data } = await s.auth.getUser();
  if (!data.user) return Response.json({ error: "Bitte zuerst anmelden." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as Body;
  if (!b.endpoint) return Response.json({ error: "Ungültiges Gerät." }, { status: 400 });
  const { error } = await s.from("push_subscriptions").delete().eq("endpoint", b.endpoint).eq("user_id", data.user.id);
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ ok: true });
}
