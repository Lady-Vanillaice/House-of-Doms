import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "./server";

/** Server-Client mit service_role (nur in API-Routen benutzen). null, wenn der Schlüssel fehlt. */
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Angemeldete Person aus dem Cookie, plus ob sie Plattform-Admin ist. */
export async function currentUser() {
  const s = await createServerClient();
  const { data } = await s.auth.getUser();
  if (!data.user) return { user: null, isAdmin: false, isCreator: false, client: s };
  const [{ data: isAdmin }, { data: isCreator }] = await Promise.all([
    s.rpc("is_platform_admin", { p_user: data.user.id }),
    s.rpc("is_creator_user", { p_user: data.user.id }),
  ]);
  return { user: data.user, isAdmin: Boolean(isAdmin), isCreator: Boolean(isCreator), client: s };
}

export function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}
