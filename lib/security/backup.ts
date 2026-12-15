import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Tägliche Datensicherung (wie bei Lady Vanillaice): alle Tabellen als JSON in den privaten
 * Speicher „private-backups“, ein Ordner pro Tag, 30 Tage aufbewahrt.
 * Hochgeladene Dateien (Fotos/Videos) werden nicht kopiert, sie liegen schon redundant bei Supabase.
 */
export const BACKUP_BUCKET = "private-backups";
const KEEP_DAYS = 30;
const PAGE = 1000;

export async function ensureBackupBucket(db: SupabaseClient) {
  const got = await db.storage.getBucket(BACKUP_BUCKET);
  if (got.error) await db.storage.createBucket(BACKUP_BUCKET, { public: false });
  const again = await db.storage.getBucket(BACKUP_BUCKET);
  if (again.error || again.data?.public) throw new Error("Sicherungs-Speicher ist nicht privat oder fehlt.");
}

export async function runBackup(db: SupabaseClient) {
  await ensureBackupBucket(db);
  const day = new Date().toISOString().slice(0, 10);
  const { data: names, error } = await db.rpc("backup_table_names");
  if (error) throw new Error(error.message);
  const summary: { table: string; rows: number; error?: string }[] = [];
  for (const table of (names ?? []) as string[]) {
    const rows: unknown[] = [];
    let failed: string | undefined;
    for (let from = 0; ; from += PAGE) {
      const { data, error: e } = await db.from(table).select("*").range(from, from + PAGE - 1);
      if (e) { failed = e.message; break; }
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    if (!failed) {
      const up = await db.storage.from(BACKUP_BUCKET).upload(`${day}/${table}.json`, JSON.stringify(rows), { contentType: "application/json", upsert: true });
      if (up.error) failed = up.error.message;
    }
    summary.push({ table, rows: rows.length, ...(failed ? { error: failed } : {}) });
  }
  await db.storage.from(BACKUP_BUCKET).upload(`${day}/_summary.json`, JSON.stringify({ created_at: new Date().toISOString(), tables: summary }), { contentType: "application/json", upsert: true });
  await pruneBackups(db);
  return { day, tables: summary.length, failed: summary.filter((s) => s.error).length };
}

export async function listBackupDays(db: SupabaseClient) {
  const { data } = await db.storage.from(BACKUP_BUCKET).list("", { limit: 200, sortBy: { column: "name", order: "desc" } });
  return (data ?? []).map((f) => f.name).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n));
}

async function pruneBackups(db: SupabaseClient) {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const day of await listBackupDays(db)) {
    if (day >= cutoff) continue;
    const { data } = await db.storage.from(BACKUP_BUCKET).list(day, { limit: 1000 });
    const paths = (data ?? []).map((f) => `${day}/${f.name}`);
    if (paths.length) await db.storage.from(BACKUP_BUCKET).remove(paths);
  }
}
