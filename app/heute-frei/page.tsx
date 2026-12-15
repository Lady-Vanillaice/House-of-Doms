"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import "../auszahlungen/payouts.css";
import "../agentur/agentur.css";
import "./heute-frei.css";

type Frei = { user_id: string; display_name: string; slug: string | null; avatar_url: string | null; free_from: string; free_until: string; formats: string[]; note: string; city: string };
type Eigen = { free_from: string; free_until: string; formats: string[]; note: string; city: string } | null;
const FORMATE: [string, string][] = [["studio", "Studio"], ["online", "Online / Cam"], ["telefon", "Telefon"], ["hausbesuch", "Hausbesuch"]];
const uhr = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const tag = (iso: string) => {
  const d = new Date(iso), heute = new Date();
  return d.toDateString() === heute.toDateString() ? "heute" : d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
};

/** „18:00“ heute -> Datum; Zeiten vor 6 Uhr zählen zur Nacht danach (wie bei der Agentur) */
function zeitHeute(hhmm: string, nachVon?: Date) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  if (nachVon && d <= nachVon) d.setDate(d.getDate() + 1);
  return d;
}

export default function HeuteFreiPage() {
  const [liste, setListe] = useState<Frei[]>([]);
  const [laden, setLaden] = useState(true);
  const [dom, setDom] = useState(false);
  const [agentur, setAgentur] = useState(false);
  const [eigen, setEigen] = useState<Eigen>(null);
  const [von, setVon] = useState("18:00"), [bis, setBis] = useState("23:00");
  const [formats, setFormats] = useState<string[]>(["studio"]);
  const [note, setNote] = useState(""), [city, setCity] = useState("");
  const [gage, setGage] = useState(""), [anAgentur, setAnAgentur] = useState(true);
  const [msg, setMsg] = useState(""), [saving, setSaving] = useState(false);

  async function load() {
    const s = createClient();
    const [{ data }, r] = await Promise.all([s.rpc("get_free_doms_now"), fetch("/api/heute-frei", { cache: "no-store" }).catch(() => null)]);
    setListe((data || []) as Frei[]);
    if (r?.ok) {
      const d = await r.json();
      setDom(true); setAgentur(!!d.agentur); setEigen(d.eigen);
      if (d.gage_cent) setGage(String(d.gage_cent / 100));
      if (d.eigen) { setFormats(d.eigen.formats); setNote(d.eigen.note); setCity(d.eigen.city); }
    }
    setLaden(false);
  }
  useEffect(() => { const n = new Date(); setVon(`${String(n.getHours()).padStart(2, "0")}:${n.getMinutes() < 30 ? "00" : "30"}`); void load(); }, []);

  async function melden(e: FormEvent) {
    e.preventDefault(); setMsg(""); setSaving(true);
    const v = zeitHeute(von), b = zeitHeute(bis, v);
    const r = await fetch("/api/heute-frei", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ von: v.toISOString(), bis: b.toISOString(), formats, note, city, gage_euro: gage.replace(",", "."), agentur: anAgentur }) });
    const d = await r.json().catch(() => ({}));
    setSaving(false);
    if (!r.ok) return setMsg(d.error || "Speichern fehlgeschlagen.");
    setMsg(d.agentur && d.agentur !== "ok" ? `Du bist frei gemeldet. Agentur: ${d.agentur}` : d.agentur === "ok" ? "Du bist frei gemeldet, auch bei der Agentur." : "Du bist frei gemeldet.");
    void load();
  }
  async function aus() {
    setSaving(true); await fetch("/api/heute-frei", { method: "DELETE" }); setSaving(false); setMsg("Freimeldung beendet."); setEigen(null); void load();
  }
  const toggle = (f: string) => setFormats((x) => (x.includes(f) ? x.filter((y) => y !== f) : [...x, f]));

  return (
    <main className="poPage">
      <header className="poHero">
        <Link href="/discover">← Discover</Link>
        <span className="poEyebrow">SPONTAN VERFÜGBAR</span>
        <h1>Heute frei.</h1>
        <p>Diese Members of the House haben heute noch Zeit, im Studio, online, am Telefon oder für einen Hausbesuch. Schnell sein lohnt sich.</p>
      </header>

      {dom && (
        <section className="poCard agCard hfEigen">
          {eigen ? <>
            <h2>Du bist frei gemeldet</h2>
            <p className="agHint">{tag(eigen.free_from)} {uhr(eigen.free_from)} bis {uhr(eigen.free_until)} Uhr · {eigen.formats.map((f) => FORMATE.find((x) => x[0] === f)?.[1]).join(", ")}</p>
            <button className="poPrimary" onClick={aus} disabled={saving}>Doch nicht frei</button>
          </> : (
            <form onSubmit={melden}>
              <h2>Du hast heute noch Zeit?</h2>
              <div className="agFelder">
                <label>Von<input type="time" value={von} onChange={(e) => setVon(e.target.value)} required /></label>
                <label>Bis<input type="time" value={bis} onChange={(e) => setBis(e.target.value)} required /></label>
              </div>
              <div className="agGrid hfFormate">
                {FORMATE.map(([id, name]) => (
                  <label key={id} className={formats.includes(id) ? "on" : ""}>
                    <input type="checkbox" checked={formats.includes(id)} onChange={() => toggle(id)} /><b>{name}</b>
                  </label>
                ))}
              </div>
              <div className="agFelder">
                <label>Ort (optional)<input value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} placeholder="z. B. München" /></label>
                <label>Kurze Info (optional)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="z. B. Klinik frei, spontane Erziehung möglich" /></label>
              </div>
              {agentur && (
                <label className={`agHaken agKlein${anAgentur ? " on" : ""}`}>
                  <input type="checkbox" checked={anAgentur} onChange={(e) => setAnAgentur(e.target.checked)} />
                  <span>Auch bei der Agentur als „heute frei“ für spontane Shows melden
                    {anAgentur && <input className="hfGage" value={gage} onChange={(e) => setGage(e.target.value)} inputMode="decimal" placeholder="Deine Gage für eine spontane Show (€)" />}
                  </span>
                </label>
              )}
              <button className="poPrimary" disabled={saving}>{saving ? "Wird gemeldet …" : "Heute frei"}</button>
              <small className="poHint">Die Meldung endet automatisch zur angegebenen Uhrzeit.</small>
            </form>
          )}
          {msg && <p className="poMessage">{msg}</p>}
        </section>
      )}

      <section className="hfListe">
        {laden ? <p>Wird geladen …</p> : liste.length === 0 ? <p className="poEmpty">Gerade hat sich niemand frei gemeldet. Schau später noch einmal vorbei.</p> : liste.map((f) => {
          const inhalt = <>
            <div className="hfBild">{f.avatar_url ? <img src={f.avatar_url} alt="" /> : <span>{f.display_name.slice(0, 1)}</span>}</div>
            <div>
              <b>{f.display_name}</b>
              <span className="hfZeit">{new Date(f.free_from) <= new Date() ? "Jetzt frei" : `Ab ${uhr(f.free_from)}`} · bis {uhr(f.free_until)} Uhr</span>
              <span className="hfTags">{f.formats.map((x) => <i key={x}>{FORMATE.find((y) => y[0] === x)?.[1]}</i>)}</span>
              {(f.city || f.note) && <small>{[f.city, f.note].filter(Boolean).join(" · ")}</small>}
            </div>
          </>;
          return f.slug ? <Link key={f.user_id} className="hfKarte" href={`/d/${encodeURIComponent(f.slug)}`}>{inhalt}</Link> : <div key={f.user_id} className="hfKarte">{inhalt}</div>;
        })}
      </section>
    </main>
  );
}
