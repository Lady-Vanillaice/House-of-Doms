"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "../../../../lib/supabase/client";
import { DEFAULT_WORN_ITEMS_TEXT, WORN_ITEM_OPTIONS } from "../../../../lib/worn-items/options";
import "../public-site.css";

type Page = { display_name: string; slug: string; text: string; theme: string };

const steps = [
  "Du schreibst unten, was du dir wünschst. Farbe und Material darfst du selbst wählen.",
  "Du bekommst einen persönlichen Preisvorschlag und eine ehrliche Antwort, was machbar ist und was nicht.",
  "Bist du einverstanden, bekommst du die Zahlungsinfos.",
  "Nach der Zahlung wird dein Stück getragen, luftdicht eingeschweißt und diskret verschickt.",
];
const rules = ["Nur ab 18 Jahren.", "Bezahlt wird im Voraus.", "Luftdicht eingeschweißt, damit der Duft erhalten bleibt.", "Diskreter Versand in neutraler Verpackung.", "Was getragen wird und wie lange, entscheidet am Ende das Member of the House."];

export default function WornItemsPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params?.slug || "").toLowerCase();
  const [page, setPage] = useState<Page | null | undefined>(undefined);
  const [items, setItems] = useState<string[]>([]);
  const [f, setF] = useState({ name: "", email: "", whatsapp: "", color: "", material: "", wishes: "", website: "" });
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [error, setError] = useState("");

  useEffect(() => { (async () => {
    const { data } = await createClient().rpc("get_worn_items_page", { p_slug: slug });
    const p = (data as Page | null) ?? null;
    setPage(p);
    if (p) document.title = `Getragene Wäsche · ${p.display_name} | House of Doms`;
  })(); }, [slug]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.email.trim() && !f.whatsapp.trim()) { setError("Bitte gib deine E-Mail oder deine WhatsApp-Nummer an."); return; }
    if (!adult) { setError("Bitte bestätige, dass du mindestens 18 Jahre alt bist."); return; }
    setBusy(true); setError("");
    const { error } = await createClient().rpc("submit_worn_item_request", {
      p_slug: slug, p_name: f.name, p_email: f.email || null, p_whatsapp: f.whatsapp || null, p_items: items,
      p_color: f.color || null, p_material: f.material || null, p_wishes: f.wishes, p_adult: adult, p_website: f.website || null,
    });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setDone(true);
  }

  if (page === undefined) return <main className="publicDomina loading">Lädt …</main>;
  if (!page) return <main className="publicDomina missing"><h1>Seite nicht gefunden</h1><p>Dieses Angebot gibt es hier nicht.</p><a href={`/d/${slug}`}>Zur Homepage</a></main>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return <main className={`publicDomina ${page.theme}`}>
    <nav><a href={`/d/${page.slug}`}>← {page.display_name}</a><div><a href="#anfragen">Anfragen</a></div></nav>
    <header><span>EIN STÜCK VON MIR</span><h1>Getragene Wäsche</h1><h2>{page.display_name}</h2><p style={{ whiteSpace: "pre-wrap" }}>{page.text || DEFAULT_WORN_ITEMS_TEXT}</p></header>
    <section className="split"><article><span>SO FUNKTIONIERT ES</span><ol className="wornList">{steps.map(s => <li key={s}>{s}</li>)}</ol></article><article><span>REGELN</span><ul className="wornList">{rules.map(r => <li key={r}>✓ {r}</li>)}</ul></article></section>
    <section id="anfragen" className="contactSection"><div><span>DEINE ANFRAGE</span><h3>Wünsche schicken</h3><p>Du bekommst eine Antwort mit Preisvorschlag per E-Mail oder WhatsApp, je nachdem, was du angibst.</p></div>
      {done ? <div className="wornDone"><strong>Anfrage gesendet</strong><p>{page.display_name} meldet sich bei dir mit einem Preisvorschlag.</p></div> :
      <form onSubmit={submit}>
        <label>Name oder Pseudonym<input value={f.name} onChange={set("name")} minLength={2} maxLength={100} required /></label>
        <div><small className="wornLabel">Was interessiert dich? (freiwillig)</small><div className="wornChips">{WORN_ITEM_OPTIONS.map(o => <button type="button" key={o} className={items.includes(o) ? "on" : ""} onClick={() => setItems(items.includes(o) ? items.filter(i => i !== o) : [...items, o])}>{o}</button>)}</div></div>
        <div className="wornTwo"><label>Farbe (freiwillig)<input value={f.color} onChange={set("color")} maxLength={100} /></label><label>Material (freiwillig)<input value={f.material} onChange={set("material")} maxLength={100} placeholder="z. B. Baumwolle, Spitze, Latex" /></label></div>
        <label>Deine Wünsche<textarea rows={5} value={f.wishes} onChange={set("wishes")} minLength={5} maxLength={2000} required placeholder="Wie lange getragen, besondere Wünsche …" /></label>
        <div className="wornTwo"><label>E-Mail<input type="email" value={f.email} onChange={set("email")} maxLength={200} /></label><label>WhatsApp<input value={f.whatsapp} onChange={set("whatsapp")} maxLength={40} placeholder="+49 …" /></label></div>
        <input className="siteChatTrap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set("website")} />
        <label className="wornCheck"><input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} /> Ich bin mindestens 18 Jahre alt.</label>
        <button disabled={busy}>{busy ? "Sendet …" : "Anfrage senden"}</button>
        {error && <p className="formMessage">{error}</p>}
        <p className="wornPrivacy">Deine Angaben sieht nur {page.display_name}. <a href="/datenschutz" target="_blank">Datenschutz</a></p>
      </form>}
    </section>
    <footer>Powered by House of Doms · Nur für Erwachsene</footer>
  </main>;
}
