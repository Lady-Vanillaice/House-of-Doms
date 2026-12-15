// Spielt neue Datenbank-Migrationen (supabase/migrations/*.sql) beim
// Vercel-Produktions-Deploy automatisch in die Supabase-Datenbank ein.
//
// - Merkt sich erledigte Dateien in deploy_meta.migrations.
// - Jede Datei laeuft in einer eigenen Transaktion; bei einem Fehler wird
//   sie komplett zurueckgerollt und der Deploy bricht ab (alte Version bleibt live).
// - Laeuft nur bei VERCEL_ENV=production (oder MIGRATE_FORCE=1) und nur, wenn
//   SUPABASE_DB_URL gesetzt ist. Sonst wird nur die Nummerierung geprueft.
// - Beim allerersten Lauf werden die Dateien aus supabase/migrations-baseline.txt
//   nur als erledigt vermerkt (die waren schon vorher in der Datenbank).
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dir = path.join(root, "supabase", "migrations");
const baselineFile = path.join(root, "supabase", "migrations-baseline.txt");
const LOCK_KEY = 74230155; // beliebige feste Zahl fuer pg_advisory_lock

const log = (...a) => console.log("[migrate]", ...a);

const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

// 1) Nummerierung pruefen: jede NNN_-Nummer darf nur einmal vorkommen.
const seen = new Map();
const dupes = [];
for (const f of files) {
  const m = /^(\d{3})_/.exec(f);
  if (!m) continue;
  if (seen.has(m[1])) dupes.push(`${seen.get(m[1])} und ${f}`);
  else seen.set(m[1], f);
}
if (dupes.length) {
  console.error("[migrate] FEHLER: Migrationsnummer doppelt vergeben:\n  " + dupes.join("\n  ") +
    "\n  Bitte die neuere Datei auf die naechste freie Nummer umbenennen.");
  process.exit(1);
}

const url = process.env.SUPABASE_DB_URL;
const isProd = process.env.VERCEL_ENV === "production" || process.env.MIGRATE_FORCE === "1";
if (!isProd) {
  log(`Kein Produktions-Deploy (VERCEL_ENV=${process.env.VERCEL_ENV ?? "-"}), Datenbank bleibt unberuehrt.`);
  process.exit(0);
}
if (!url) {
  log("WARNUNG: SUPABASE_DB_URL ist nicht gesetzt, Migrationen werden NICHT eingespielt.");
  process.exit(0);
}

const baseline = readFileSync(baselineFile, "utf8")
  .split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

const sha = (s) => createHash("sha256").update(s).digest("hex");

const { default: pg } = await import("pg");
const client = new pg.Client({
  connectionString: url,
  ssl: url.includes("sslmode=disable") ? false : { rejectUnauthorized: false },
  application_name: "vercel-deploy-migrate",
});

let exitCode = 0;
try {
  await client.connect();
  await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
  await client.query(`
    create schema if not exists deploy_meta;
    revoke all on schema deploy_meta from public;
    create table if not exists deploy_meta.migrations (
      filename   text primary key,
      checksum   text not null,
      applied_at timestamptz not null default now(),
      source     text not null default 'deploy',
      deployment text
    );`);
  for (const role of ["anon", "authenticated"]) {
    const r = await client.query("select 1 from pg_roles where rolname=$1", [role]);
    if (r.rowCount) await client.query(`revoke all on schema deploy_meta from ${role}`);
  }

  const { rows } = await client.query("select filename, checksum from deploy_meta.migrations");
  const done = new Map(rows.map((r) => [r.filename, r.checksum]));

  if (done.size === 0) {
    await client.query("begin");
    for (const f of baseline) {
      if (!files.includes(f)) continue;
      const body = readFileSync(path.join(dir, f), "utf8");
      await client.query(
        "insert into deploy_meta.migrations(filename, checksum, source) values ($1,$2,'baseline') on conflict do nothing",
        [f, sha(body)]);
      done.set(f, sha(body));
    }
    await client.query("commit");
    log(`Erster Lauf: ${done.size} schon vorhandene Migrationen als erledigt vermerkt.`);
  }

  const pending = files.filter((f) => !done.has(f));
  for (const f of files) {
    if (!done.has(f)) continue;
    const body = readFileSync(path.join(dir, f), "utf8");
    if (done.get(f) !== sha(body)) log(`Hinweis: ${f} wurde nach dem Einspielen geaendert (wird nicht erneut ausgefuehrt).`);
  }

  if (!pending.length) log("Datenbank ist aktuell, nichts einzuspielen.");
  for (const f of pending) {
    const body = readFileSync(path.join(dir, f), "utf8");
    log(`Spiele ${f} ein ...`);
    try {
      await client.query("begin");
      await client.query(body);
      await client.query(
        "insert into deploy_meta.migrations(filename, checksum, deployment) values ($1,$2,$3)",
        [f, sha(body), process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? null]);
      await client.query("commit");
      log(`  ok: ${f}`);
    } catch (err) {
      await client.query("rollback").catch(() => {});
      console.error(`[migrate] FEHLER in ${f}: ${err.message}`);
      if (err.position) console.error(`[migrate]   Position im SQL: ${err.position}`);
      console.error("[migrate] Diese Datei wurde komplett zurueckgerollt. Deploy wird abgebrochen.");
      exitCode = 1;
      break;
    }
  }
  if (exitCode === 0) await client.query("select pg_notify('pgrst','reload schema')");
} catch (err) {
  console.error("[migrate] FEHLER bei der Datenbankverbindung:", err.message);
  exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
process.exit(exitCode);
