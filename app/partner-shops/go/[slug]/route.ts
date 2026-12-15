import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const fallback = new URL("/partner-shops", request.url);
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("track_partner_shop_click", { p_slug: String(slug || "").toLowerCase() });
    if (error || !data || typeof data !== "string" || !/^https:\/\//i.test(data)) return NextResponse.redirect(fallback, 302);
    const target = new URL(data);
    if (!target.searchParams.has("utm_source")) {
      target.searchParams.set("utm_source", "house-of-doms");
      target.searchParams.set("utm_medium", "partner");
    }
    return NextResponse.redirect(target.toString(), 302);
  } catch {
    return NextResponse.redirect(fallback, 302);
  }
}
