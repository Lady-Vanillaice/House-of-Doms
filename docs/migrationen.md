# Datenbank-Updates (Migrationen) laufen automatisch beim Deploy

Seit 2026-12-15 werden neue Dateien in `supabase/migrations/` beim **Produktions-Deploy auf Vercel** automatisch in die Supabase-Datenbank eingespielt. Niemand muss mehr per SQL-Editor oder Supabase-Connector (`apply_migration`) etwas einspielen.

## Ablauf

`npm run build` = `check:flow` → `next build` → `node scripts/migrate.mjs`

1. Prüft, dass keine `NNN_`-Nummer doppelt vergeben ist (sonst Abbruch, auch lokal und in Vorschau-Deploys).
2. Nur bei `VERCEL_ENV=production` und gesetztem `SUPABASE_DB_URL` geht es weiter. Vorschau-Deploys fassen die Datenbank nie an.
3. Holt eine Sperre (`pg_advisory_lock`), damit zwei Deploys nicht gleichzeitig migrieren.
4. Legt bei Bedarf `deploy_meta.migrations` an (für `anon`/`authenticated` gesperrt) und vermerkt beim ersten Lauf alle Dateien aus `supabase/migrations-baseline.txt` als erledigt, ohne sie auszuführen.
5. Spielt jede noch nicht vermerkte Datei in alphabetischer Reihenfolge ein, **jede in einer eigenen Transaktion**. Bei einem Fehler wird die Datei komplett zurückgerollt, der Build schlägt fehl und die bisherige Version bleibt live.

Weil die Migration erst nach einem erfolgreichen `next build` läuft, verändert ein kaputter Code-Stand die Datenbank nicht.

## Regeln für neue Migrationen

- Dateiname `NNN_kurzer_name.sql`, nächste freie Nummer nach der höchsten in `main`. Parallel arbeitende Threads: vor dem Merge noch einmal `main` holen und ggf. umbenennen; doppelte Nummern brechen den Build ab.
- Kein eigenes `begin;`/`commit;` in der Datei und kein `create index concurrently` (läuft nicht in einer Transaktion).
- Möglichst idempotent (`if not exists`, `create or replace`) und rückwärtskompatibel, weil die alte Version noch kurz live ist.
- Eine eingespielte Datei nie mehr ändern; Korrekturen kommen als neue Datei.
- `supabase/migrations-baseline.txt` nie erweitern.

## Einrichtung (einmalig)

Vercel → Projekt house-of-doms → Settings → Environment Variables:
`SUPABASE_DB_URL` = Postgres-URI des **Session Poolers** aus Supabase (Connect → Session pooler, Port 5432), nur für **Production**, als *Sensitive*.

## Nachsehen, was eingespielt ist

```sql
select filename, source, applied_at from deploy_meta.migrations order by applied_at desc;
```

Die Ausgabe des Laufs steht im Vercel-Build-Log unter `[migrate]`.
