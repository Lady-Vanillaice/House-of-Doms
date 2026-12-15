"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import { DEFAULT_WORN_ITEMS_TEXT, roundTo5, whatsappLink, wornItemsOfferMessage } from "../../lib/worn-items/options";
import "../chat/chat.css";
import "./waesche.css";

type Req = { id: string; name: string; email: string | null; whatsapp: string | null; items: string[]; color: string | null; material: string | null; wishes: string; status: "open" | "offered" | "paid" | "declined"; offer_price_cents: number | null; offer_text: string | null; offered_at: string | null; offered_via: string | null; paid_at: string | null; paid_amount_cents: number | null; created_at: string };
type Site = { slug: string; display_name: string; is_published: boolean; worn_items_enabled: boolean; worn_items_text: string };

const LABEL: Record<Req["status"], string> = { open: "Offen", offered: "Angebot geschickt", paid: "Bezahlt", declined: "Abgesagt" };
const when = (iso: string) => new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(iso));
const eur = (c: number | null) => c == null ? "–" : `${Math.round(c / 100)} €`;

export default function WornItemsAdmin() {
  const [rows, setRows] = useState<Req[]>([]);
  const [site, setSite] = useState<Site | null | undefined>(undefined);
  const [filter, setFilter] = useState<"active" | "all">("active");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const s = createClient();
    const { data: u } = await s.auth.getUser();
    if (!u.user) { location.href = "/anmelden?next=/waesche"; return; }
    const [{ data }, { data: st }] = await Promise.all([
      s.from("worn_item_requests").select("*").order("created_at", { ascending: false }),
      s.from("domina_sites").select("slug,display_name,is_published,worn_items_enabled,worn_items_text").eq("owner_id", u.user.id).maybeSingle(),
    ]);
    setRows((data || []) as Req[]);
    const next = (st as Site | null) ?? null;
    setSite(next);
    if (next) setText(next.worn_items_text || "");
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function saveSettings(enabled: boolean) {
    if (!site) return;
    const { error } = await createClient().rpc("set_my_worn_items", { p_enabled: enabled, p_text: text });
    if (error) { setMsg(error.message); return; }
    setSite({ ...site, worn_items_enabled: enabled, worn_items_text: text });
    setMsg(enabled ? "Gespeichert. Das Angebot ist auf deiner Homepage sichtbar." : "Gespeichert. Das Angebot ist ausgeblendet.");
  }

  const shown = rows.filter(r => filter === "all" || r.status === "open" || r.status === "offered");
  const openCount = rows.filter(r => r.status === "open").length;
  const paidSum = rows.filter(r => r.status === "paid").reduce((a, r) => a + (r.paid_amount_cents || 0), 0);

  return <main className="chatInbox">
    <header>
      <Link href="/dashboard">← Dashboard</Link>
      <span>GETRAGENE WÄSCHE</span>
      <h1>Wäsche-Anfragen</h1>
      <p>Kund:innen schicken über deine Homepage ihre Wünsche. Du antwortest mit einem Preisvorschlag per E-Mail oder WhatsApp. Sobald bezahlt ist, landet der Betrag automatisch im Kassenbuch.</p>
      {site === null && <p className="chatWarn">Du hast noch keine Homepage. <Link href="/homepage-builder">Homepage anlegen</Link>, dann kannst du das Angebot einschalten.</p>}
      {site && <div className="wornSettings">
        <div className="chatSiteBar">
          <span>Angebot auf deiner Homepage: <b>{site.worn_items_enabled ? "AN" : "AUS"}</b>{!site.is_published && " (Homepage ist noch nicht veröffentlicht)"}</span>
          <button type="button" onClick={() => void saveSettings(!site.worn_items_enabled)}>{site.worn_items_enabled ? "Ausschalten" : "Einschalten"}</button>
          {site.is_published && site.worn_items_enabled && <a href={`/d/${site.slug}/waesche`} target="_blank">Seite ansehen ↗</a>}
        </div>
        <details><summary>Eigenen Text für die Seite</summary><textarea rows={4} value={text} maxLength={3000} placeholder={DEFAULT_WORN_ITEMS_TEXT} onChange={e => setText(e.target.value)} /><button type="button" className="wornSave" onClick={() => void saveSettings(site.worn_items_enabled)}>Text speichern</button></details>
      </div>}
      {msg && <p className="chatNote">{msg}</p>}
    </header>
    <section className="wornStats"><div><b>{openCount}</b><span>offen</span></div><div><b>{rows.filter(r => r.status === "offered").length}</b><span>Angebot geschickt</span></div><div><b>{eur(paidSum)}</b><span>bezahlt gesamt</span></div>
      <div className="wornFilter"><button className={filter === "active" ? "on" : ""} onClick={() => setFilter("active")}>Aktiv</button><button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>Alle</button></div></section>
    <section className="wornGrid">
      {shown.length === 0 && <p className="chatEmpty">Keine Anfragen{filter === "active" ? " offen" : ""}.</p>}
      {shown.map(r => <RequestCard key={r.id} r={r} domina={site?.display_name || ""} onChanged={load} />)}
    </section>
  </main>;
}

function RequestCard({ r, domina, onChanged }: { r: Req; domina: string; onChanged: () => Promise<void> }) {
  const [price, setPrice] = useState(r.offer_price_cents ? String(r.offer_price_cents / 100) : "");
  const [text, setText] = useState(r.offer_text || "");
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [paidEur, setPaidEur] = useState(r.offer_price_cents ? String(r.offer_price_cents / 100) : "");
  const [method, setMethod] = useState("");
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false), [payOpen, setPayOpen] = useState(false);
  const rounded = roundTo5(Number(price.replace(",", ".")) || 0);

  async function offer(via: "email" | "whatsapp") {
    setBusy(true); setNote("");
    const win = via === "whatsapp" && r.whatsapp ? window.open("about:blank", "_blank") : null;
    const { error } = await createClient().rpc("offer_worn_item_request", { p_id: r.id, p_price_eur: Number(price.replace(",", ".")), p_text: text, p_via: via });
    setBusy(false);
    if (error) { win?.close(); setNote(error.message); return; }
    if (via === "whatsapp" && r.whatsapp) {
      const url = whatsappLink(r.whatsapp, wornItemsOfferMessage(r.name, rounded, text, domina));
      if (win) win.location.href = url; else window.location.href = url;
    }
    setNote(via === "email" ? `Angebot über ${rounded} € per E-Mail vorgemerkt.` : `WhatsApp mit ${rounded} € geöffnet.`);
    await onChanged();
  }
  async function status(s: Req["status"] | "paid") {
    setBusy(true); setNote("");
    const { error } = await createClient().rpc("set_worn_item_status", s === "paid"
      ? { p_id: r.id, p_status: "paid", p_paid_at: paidAt, p_paid_eur: Number(paidEur.replace(",", ".")) || null, p_payment_method: method || null }
      : { p_id: r.id, p_status: s });
    setBusy(false);
    if (error) { setNote(error.message); return; }
    if (s === "paid") setNote("Als bezahlt eingetragen, Kassenbuch-Eintrag angelegt.");
    setPayOpen(false);
    await onChanged();
  }
  async function remove() {
    if (!window.confirm(`Anfrage von ${r.name} löschen?`)) return;
    await createClient().from("worn_item_requests").delete().eq("id", r.id);
    await onChanged();
  }

  return <article className={`wornCard ${r.status}`}>
    <div className="wornHead"><div><strong>{r.name}</strong><small>{when(r.created_at)}</small></div><i>{LABEL[r.status]}</i></div>
    {r.items.length > 0 && <div className="wornTags">{r.items.map(x => <span key={x}>{x}</span>)}</div>}
    {(r.color || r.material) && <p className="wornMeta">{r.color && <>Farbe: <b>{r.color}</b> </>}{r.material && <>Material: <b>{r.material}</b></>}</p>}
    <p className="wornWishes">{r.wishes}</p>
    <p className="wornContact">{r.email && <a href={`mailto:${r.email}`}>{r.email}</a>}{r.whatsapp && <span>WhatsApp {r.whatsapp}</span>}</p>
    {r.status !== "paid" && r.status !== "declined" && <div className="wornOffer">
      <label>Preis (€, wird auf volle 5 € gerundet)<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="z. B. 45" />{price && <small>= {rounded} €</small>}</label>
      <label>Was ist machbar?<textarea rows={3} value={text} onChange={e => setText(e.target.value)} maxLength={3000} placeholder="z. B. Socken 3 Tage getragen gehen gern, Latex nur in Schwarz." /></label>
      <div className="wornBtns">{r.whatsapp && <button disabled={busy} onClick={() => void offer("whatsapp")}>Per WhatsApp senden</button>}{r.email && <button disabled={busy} onClick={() => void offer("email")}>Per E-Mail senden</button>}</div>
      {r.offered_at && <small>Zuletzt angeboten: {eur(r.offer_price_cents)} am {when(r.offered_at)} ({r.offered_via === "email" ? "E-Mail" : "WhatsApp"})</small>}
    </div>}
    {r.status === "paid" && <p className="wornPaid">Bezahlt: <b>{eur(r.paid_amount_cents)}</b>{r.paid_at && <> am {new Date(r.paid_at).toLocaleDateString("de-DE")}</>} · im Kassenbuch</p>}
    {payOpen && <div className="wornPay"><label>Bezahlt am<input type="date" value={paidAt} onChange={e => setPaidAt(e.target.value)} /></label><label>Betrag (€)<input inputMode="decimal" value={paidEur} onChange={e => setPaidEur(e.target.value)} /></label><label>Zahlungsart<input value={method} onChange={e => setMethod(e.target.value)} placeholder="PayPal, Überweisung …" /></label><button disabled={busy} onClick={() => void status("paid")}>Speichern + Kassenbuch</button></div>}
    <div className="wornActions">
      {r.status !== "paid" && <button onClick={() => setPayOpen(v => !v)}>Bezahlt …</button>}
      {r.status !== "declined" && r.status !== "paid" && <button onClick={() => void status("declined")}>Absagen</button>}
      {(r.status === "declined" || r.status === "paid") && <button onClick={() => void status("open")}>Wieder öffnen</button>}
      <button className="danger" onClick={() => void remove()}>Löschen</button>
    </div>
    {note && <p className="chatNote">{note}</p>}
  </article>;
}
