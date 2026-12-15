import { createClient } from "@supabase/supabase-js";
import type { OeffentlicheRechnung } from "./types";

const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rechnung über den geheimen Link laden (ohne Anmeldung, über die öffentliche RPC). */
export async function rechnungLaden(token: string): Promise<OeffentlicheRechnung | null> {
  if (!TOKEN.test(token)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  const s = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await s.rpc("get_public_invoice", { p_token: token });
  const r = (data || [])[0] as OeffentlicheRechnung | undefined;
  return r ? { ...r, vat_rate: Number(r.vat_rate), items: Array.isArray(r.items) ? r.items : [] } : null;
}
