"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import "../admin.css";

type File = { name: string; size: number | null; url: string | null };

export default function BackupPage() {
  const [days, setDays] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/backups");
    const json = await res.json();
    if (!res.ok) { setMsg(json.error || "Kein Zugriff."); return; }
    setDays(json.days || []);
  }
  useEffect(() => { void load(); }, []);

  async function openDay(day: string) {
    if (open === day) { setOpen(null); return; }
    setOpen(day); setFiles([]);
    const res = await fetch(`/api/admin/backups?day=${day}`);
    const json = await res.json();
    if (!res.ok) { setMsg(json.error || "Fehler."); return; }
    setFiles(json.files || []);
  }

  async function runNow() {
    setBusy(true); setMsg("Sicherung läuft …");
    const res = await fetch("/api/admin/backups", { method: "POST" });
    const json = await res.json();
    setBusy(false);
    setMsg(res.ok ? `Sicherung fertig: ${json.tables} Tabellen${json.failed ? `, ${json.failed} mit Fehler` : ""}.` : json.error || "Fehler.");
    await load();
  }

  const kb = (n: number | null) => (n == null ? "" : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

  return (
    <main className="platformAdmin">
      <header>
        <Link href="/plattform-admin">← Plattform-Admin</Link>
        <span>DATENSICHERUNG</span>
        <h1>Tägliche Sicherung</h1>
        <p>Jede Nacht um 03:30 Uhr werden alle Tabellen in einen privaten Speicher gesichert und 30 Tage aufbewahrt. Fotos und Videos liegen bei Supabase und werden nicht doppelt kopiert.</p>
      </header>
      {msg && <section className="notice">{msg}</section>}
      <section>
        <button className="primary" disabled={busy} onClick={() => void runNow()}>{busy ? "Läuft …" : "Jetzt sichern"}</button>
      </section>
      <section>
        <h2>{days.length} Sicherungen</h2>
        {days.length === 0 && <p>Noch keine Sicherung vorhanden.</p>}
        {days.map((d) => (
          <article key={d} className="backupDay">
            <button onClick={() => void openDay(d)}>{open === d ? "▾" : "▸"} {new Date(d + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}</button>
            {open === d && (
              <ul>
                {files.map((f) => (
                  <li key={f.name}>{f.url ? <a href={f.url}>{f.name}</a> : f.name} <small>{kb(f.size)}</small></li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </section>
    </main>
  );
}
