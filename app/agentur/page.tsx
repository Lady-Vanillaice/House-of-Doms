"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import "../auszahlungen/payouts.css";
import "./agentur.css";

const KATEGORIEN: [string, string, string][] = [
  ["domina", "Domina-Show", "Show auf Geburtstag, JGA oder Firmenfeier"],
  ["fetisch-show", "Fetisch-Show", "Latex, Leder, Rollenspiel als Bühnenshow"],
  ["bondage-show", "Bondage- / Shibari-Show", "Kunstvolle Fesselung mit Seilen"],
  ["sklavenversteigerung", "Sklavenversteigerung", "Spaß-Auktion, z. B. für den Bräutigam"],
  ["domina-bedienung", "Domina-Bedienung", "Strenge Bedienung im Domina-Outfit"],
  ["fetisch-shooting", "Fetisch-Shooting", "Fotoshooting in Latex, Leder oder Bizarr-Look"],
];
const STUFEN: [string, string, string][] = [
  ["soft", "Soft", "frech & verspielt"],
  ["medium", "Medium", "streng & dominant"],
  ["intensiv", "Intensiv", "Herrin pur"],
];
const PUBLIKUM: [string, string][] = [
  ["zuschauen", "Publikum schaut nur zu"],
  ["mitmachen", "Publikum macht vom Platz aus mit"],
  ["buehne", "Devoter Gast auf der Bühne"],
  ["sklave", "Ich bringe meinen eigenen Sklaven mit"],
];
const STATUS: Record<string, string> = {
  neu: "Angemeldet – wartet auf Freigabe durch die Agentur",
  aktiv: "Freigeschaltet – du bekommst Anfragen von der Agentur",
  pausiert: "Pausiert",
  gesperrt: "Gesperrt – bitte melde dich bei der Agentur",
};

type Form = {
  kuenstlername: string; vorname: string; nachname: string; telefon: string; plz: string; ort: string; entfernung_km: number;
  beschreibung: string; weitere: string; leistungen: string[]; domina_stufen: string[]; domina_publikum: string[]; einverstanden: boolean;
};
type Konto = { status: string; oeffentlich: boolean; passwort: boolean; leistungen: string[] } | null;
const LEER: Form = { kuenstlername: "", vorname: "", nachname: "", telefon: "", plz: "", ort: "", entfernung_km: 100, beschreibung: "", weitere: "", leistungen: ["domina"], domina_stufen: ["soft"], domina_publikum: [], einverstanden: false };

export default function AgenturPage() {
  const [state, setState] = useState<"loading" | "denied" | "ready">("loading");
  const [aktiv, setAktiv] = useState(false);
  const [haken, setHaken] = useState(false);
  const [form, setForm] = useState<Form>(LEER);
  const [konto, setKonto] = useState<Konto>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    const r = await fetch("/api/agentur", { cache: "no-store" });
    if (r.status === 401) { window.location.href = "/anmelden?next=/agentur"; return; }
    if (r.status === 403) { setState("denied"); return; }
    const d = await r.json();
    if (d.angaben) { setForm({ ...LEER, ...d.angaben, einverstanden: !!d.angaben.aktiv }); setAktiv(!!d.angaben.aktiv); setHaken(!!d.angaben.aktiv); }
    setKonto(d.konto ?? null);
    if (d.hinweis) setMessage(d.hinweis);
    setState("ready");
  }
  useEffect(() => { void load(); }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (k: "leistungen" | "domina_stufen" | "domina_publikum", v: string) =>
    setForm((f) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setMessage(""); setSaving(true);
    const r = await fetch("/api/agentur", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
    const d = await r.json().catch(() => ({}));
    setSaving(false);
    if (!r.ok) return setMessage(d.error || "Speichern fehlgeschlagen.");
    setMessage(d.ergebnis?.status === "neu"
      ? "Geschafft! Dein Konto bei der Agentur ist angelegt. Schau in dein E-Mail-Postfach: Dort ist der Link, mit dem du dein Passwort festlegst."
      : "Gespeichert. Deine Angaben bei der Agentur sind aktualisiert.");
    setAktiv(true);
    void load();
  }

  async function abmelden() {
    if (!aktiv) { setHaken(false); return; }
    setSaving(true); setMessage("");
    const r = await fetch("/api/agentur", { method: "DELETE" });
    const d = await r.json().catch(() => ({}));
    setSaving(false);
    if (!r.ok) return setMessage(d.error || "Abmelden fehlgeschlagen.");
    setAktiv(false); setHaken(false); setKonto(null);
    setMessage("Du bist bei der Agentur abgemeldet. Dein Agentur-Profil ist pausiert und du bekommst keine Anfragen mehr.");
  }

  if (state === "loading") return <main className="poPage"><p>Wird geladen …</p></main>;
  if (state === "denied") return <main className="poPage"><p>Dieser Bereich ist nur für Members of the House.</p></main>;

  return (
    <main className="poPage">
      <header className="poHero">
        <Link href="/hub">← Creator-Bereich</Link>
        <span className="poEyebrow">HERZBLUTMADLS KÜNSTLERAGENTUR</span>
        <h1>Auch über die Agentur buchbar.</h1>
        <p>
          Mit einem Haken bekommst du zusätzlich ein Konto bei der Herzblutmadls Künstleragentur
          (agentur-herzblutmadls.com). Dort buchen Kunden Domina-Shows und mehr für Geburtstage, Junggesellenabschiede und Firmenfeiern.
          Freiwillig, jederzeit wieder abwählbar.
        </p>
      </header>

      {konto && (
        <section className="agStatus">
          <span>Dein Agentur-Konto</span>
          <strong>{STATUS[konto.status] ?? konto.status}</strong>
          {!konto.passwort && <small>Du hast noch kein Passwort festgelegt. Den Link findest du in deiner E-Mail.</small>}
          {konto.leistungen.length > 0 && <small>Leistungen: {konto.leistungen.join(", ")}</small>}
          <a href="https://agentur-herzblutmadls.com/kuenstlerin" target="_blank" rel="noreferrer">Zum Agentur-Bereich →</a>
        </section>
      )}

      <form className="poCard agCard" onSubmit={save}>
        <label className={`agHaken${haken ? " on" : ""}`}>
          <input type="checkbox" checked={haken} onChange={(e) => (e.target.checked ? setHaken(true) : void abmelden())} disabled={saving} />
          <span><b>Ja, ich möchte auch über die Agentur gebucht werden.</b><small>Es wird ein Konto bei agentur-herzblutmadls.com angelegt.</small></span>
        </label>

        {haken && <>
          <h2>Was bietest du an?</h2>
          <div className="agGrid">
            {KATEGORIEN.map(([id, name, info]) => (
              <label key={id} className={form.leistungen.includes(id) ? "on" : ""}>
                <input type="checkbox" checked={form.leistungen.includes(id)} onChange={() => toggle("leistungen", id)} />
                <b>{name}</b><small>{info}</small>
              </label>
            ))}
          </div>
          <label>Noch etwas anderes? (wird bei der Agentur automatisch eine neue Kategorie)
            <input value={form.weitere} onChange={(e) => set("weitere", e.target.value)} placeholder="z. B. Latex-Walk-Act, Pet-Play-Show" maxLength={300} />
          </label>

          {form.leistungen.includes("domina") && <>
            <h2>Domina-Show</h2>
            <p className="agHint">Welche Stufen machst du? Der Kunde wählt eine davon.</p>
            <div className="agGrid agGrid3">
              {STUFEN.map(([id, name, info]) => (
                <label key={id} className={form.domina_stufen.includes(id) ? "on" : ""}>
                  <input type="checkbox" checked={form.domina_stufen.includes(id)} onChange={() => toggle("domina_stufen", id)} />
                  <b>{name}</b><small>{info}</small>
                </label>
              ))}
            </div>
            <p className="agHint">Wie darf das Publikum einbezogen werden? (nichts angehakt = alles außer eigenem Sklaven)</p>
            <div className="agGrid">
              {PUBLIKUM.map(([id, name]) => (
                <label key={id} className={form.domina_publikum.includes(id) ? "on" : ""}>
                  <input type="checkbox" checked={form.domina_publikum.includes(id)} onChange={() => toggle("domina_publikum", id)} />
                  <b>{name}</b>
                </label>
              ))}
            </div>
          </>}

          <h2>Deine Angaben für die Agentur</h2>
          <div className="agFelder">
            <label>Künstlername *<input value={form.kuenstlername} onChange={(e) => set("kuenstlername", e.target.value)} required maxLength={60} /></label>
            <label>Telefon<input value={form.telefon} onChange={(e) => set("telefon", e.target.value)} maxLength={40} /></label>
            <label>Vorname<input value={form.vorname} onChange={(e) => set("vorname", e.target.value)} maxLength={60} /></label>
            <label>Nachname<input value={form.nachname} onChange={(e) => set("nachname", e.target.value)} maxLength={60} /></label>
            <label>PLZ *<input value={form.plz} onChange={(e) => set("plz", e.target.value)} required inputMode="numeric" maxLength={5} /></label>
            <label>Ort<input value={form.ort} onChange={(e) => set("ort", e.target.value)} maxLength={80} /></label>
            <label>Wie weit fährst du? (km)<input type="number" min={5} max={1000} value={form.entfernung_km} onChange={(e) => set("entfernung_km", Number(e.target.value))} /></label>
          </div>
          <label>Kurz über dich (für dein Agentur-Profil)
            <textarea rows={4} value={form.beschreibung} onChange={(e) => set("beschreibung", e.target.value)} maxLength={3000} />
          </label>
          <label className="agHaken agKlein">
            <input type="checkbox" checked={form.einverstanden} onChange={(e) => set("einverstanden", e.target.checked)} />
            <span>Ich bin einverstanden, dass House of Doms diese Angaben, meine E-Mail-Adresse und mein Profilbild an die Herzblutmadls Künstleragentur überträgt. Öffentlich sichtbar werde ich dort erst nach Freigabe.</span>
          </label>
          <button className="poPrimary" disabled={saving}>{saving ? "Wird übertragen …" : aktiv ? "Angaben aktualisieren" : "Agentur-Konto anlegen"}</button>
        </>}
        {message && <p className="poMessage">{message}</p>}
      </form>
    </main>
  );
}
