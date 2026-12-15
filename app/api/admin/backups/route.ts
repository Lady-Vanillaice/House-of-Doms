import { NextRequest, NextResponse } from "next/server";
import { adminClient, currentUser } from "../../../../lib/supabase/admin";
import { BACKUP_BUCKET, listBackupDays, runBackup } from "../../../../lib/security/backup";

/** Nur Plattform-Admins: Sicherungen auflisten, Download-Link holen, Sicherung sofort starten. */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function guard() {
  const me = await currentUser();
  if (!me.user) return { error: NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 }) };
  if (!me.isAdmin) return { error: NextResponse.json({ error: "Nur für Plattform-Admins." }, { status: 403 }) };
  const db = adminClient();
  if (!db) return { error: NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY fehlt in Vercel." }, { status: 503 }) };
  return { db };
}

export async function GET(req: NextRequest) {
  const g = await guard();
  if ("error" in g) return g.error;
  const day = req.nextUrl.searchParams.get("day");
  if (day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NextResponse.json({ error: "Ungültiger Tag." }, { status: 400 });
    const { data } = await g.db.storage.from(BACKUP_BUCKET).list(day, { limit: 1000, sortBy: { column: "name", order: "asc" } });
    const files = await Promise.all((data ?? []).map(async (f) => {
      const { data: signed } = await g.db.storage.from(BACKUP_BUCKET).createSignedUrl(`${day}/${f.name}`, 600, { download: `house-of-doms-${day}-${f.name}` });
      return { name: f.name, size: (f.metadata as { size?: number } | null)?.size ?? null, url: signed?.signedUrl ?? null };
    }));
    return NextResponse.json({ day, files });
  }
  try {
    return NextResponse.json({ days: await listBackupDays(g.db) });
  } catch {
    return NextResponse.json({ days: [] });
  }
}

export async function POST() {
  const g = await guard();
  if ("error" in g) return g.error;
  try {
    return NextResponse.json({ ok: true, ...(await runBackup(g.db)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
