"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { eur, formatDateLong, hm, STATUS_LABELS, BookingStatus } from "../../../lib/booking/pricing";
import "../booking/booking.css";

type Note = {
  pseudonym?: string | null;
  phone?: string | null;
  vorlieben?: string | null;
  tabus?: string | null;
  gesundheit?: string | null;
  safeword?: string | null;
  admin_note?: string | null;
  special_rules?: string | null;
};
type Customer = {
  customer_key: string;
  user_id: string | null;
  names: string[] | null;
  email: string | null;
  phones: string[] | null;
  visits_count: number;
  bookings_count: number;
  last_visit: string | null;
  next_booking: string | null;
  last_booking_id: string | null;
  booking_profile: { vorlieben?: string; tabus?: string; gesundheit?: string; safeword?: string } | null;
  note: Note | null;
};
type Visit = {
  id: string;
  event_date: string | null;
  starts_at: string | null;
  ends_at: string | null;
  status: BookingStatus;
  session_type: string;
  duration_minutes: number | null;
  price_cents: number | null;
  session_report: Record<string, string> | null;
  dom_note: string | null;
};

type Group = "all" | "regular" | "new" | "never";
type Sort = "recent" | "visits" | "name";

const dateShort = (v: string | null) => (v ? new Date(`${v}T12:00:00`).toLocaleDateString("de-DE") : "—");
const nameOf = (c: Customer) => c.note?.pseudonym || c.names?.[0] || c.email?.split("@")[0] || "Gast";
const phoneOf = (c: Customer) => c.note?.phone || c.phones?.[0] || null;
const waLink = (phone: string) => {
  const digits = phone.replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^00/, "").replace(/^0/, "49");
  return digits.length >= 7 ? `https://wa.me/${digits}` : null;
};

export default function CustomersPage() {
  const [rows, setRows] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<Group>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = "/anmelden?next=/kalender/kunden";
      return;
    }
    const { data, error } = await supabase.rpc("get_my_customers");
    if (error) setMsg(error.message);
    else setRows((data ?? []) as Customer[]);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
    try {
      const key = new URLSearchParams(window.location.search).get("key");
      if (key) setOpen(key);
    } catch {
      /* ohne URL */
    }
  }, [load]);

  const counts = {
    all: rows.length,
    regular: rows.filter((c) => c.visits_count >= 3).length,
    new: rows.filter((c) => c.visits_count >= 1 && c.visits_count < 3).length,
    never: rows.filter((c) => c.visits_count === 0).length,
  };
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((c) => {
      if (group === "regular" && c.visits_count < 3) return false;
      if (group === "new" && (c.visits_count < 1 || c.visits_count >= 3)) return false;
      if (group === "never" && c.visits_count !== 0) return false;
      if (!q) return true;
      const n = c.note ?? {};
      const p = c.booking_profile ?? {};
      return [c.email, ...(c.names ?? []), ...(c.phones ?? []), n.pseudonym, n.phone, n.vorlieben, n.tabus, n.gesundheit, n.safeword, n.admin_note, n.special_rules, p.vorlieben, p.tabus, p.gesundheit, p.safeword]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    return [...list].sort((a, b) => {
      if (sort === "visits") return b.visits_count - a.visits_count || nameOf(a).localeCompare(nameOf(b), "de");
      if (sort === "name") return nameOf(a).localeCompare(nameOf(b), "de");
      return (b.last_visit ?? b.next_booking ?? "").localeCompare(a.last_visit ?? a.next_booking ?? "");
    });
  }, [rows, search, group, sort]);

  function exportCsv() {
    const head = ["Name", "Besuche", "Termine", "Zuletzt da", "Nächster Termin", "E-Mail", "Telefon", "Safeword", "Tabus", "Gesundheit", "Sonderregeln"];
    const list = [...rows].sort((a, b) => b.visits_count - a.visits_count);
    const body = list.map((c) => [nameOf(c), c.visits_count, c.bookings_count, c.last_visit ?? "", c.next_booking ?? "", c.email ?? "", phoneOf(c) ?? "",
      c.note?.safeword || c.booking_profile?.safeword || "", c.note?.tabus || c.booking_profile?.tabus || "", c.note?.gesundheit || c.booking_profile?.gesundheit || "", c.note?.special_rules || ""]);
    const csv = [head, ...body].map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `kundenuebersicht-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const chip = (active: boolean) => `bk-chip ${active ? "active" : ""}`;

  return (
    <main style={{ minHeight: "100vh", background: "#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <div className="bk-admin" style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        <header>
          <Link href="/kalender" style={{ color: "#d6b56a", textDecoration: "none" }}>← Kalender</Link>
          <span className="bk-eyebrow" style={{ marginTop: 18 }}>MEMBER OF THE HOUSE · KUNDEN</span>
          <h1 style={{ font: "42px Georgia,serif", margin: "8px 0" }}>Kundenliste</h1>
          <p style={{ color: "#aaa1ae", margin: 0 }}>
            Deine Kunden aus allen Buchungen, mit Session-Historie und persönlichen Hinweisen. Nur du siehst diese Angaben.{" "}
            <Link href="/kalender/buchungen" style={{ color: "#d6b56a" }}>Buchungen</Link> · <Link href="/kalender/terminplan" style={{ color: "#d6b56a" }}>Terminplan</Link>
          </p>
        </header>

        <div className="bk-cust-bar">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Kunde suchen: Name, E-Mail, Telefon, Safeword …" />
          <div className="bk-cust-chips">
            <button type="button" className={chip(group === "all")} onClick={() => setGroup("all")}>Alle {counts.all}</button>
            <button type="button" className={chip(group === "regular")} onClick={() => setGroup("regular")}>Stammkunden {counts.regular}</button>
            <button type="button" className={chip(group === "new")} onClick={() => setGroup("new")}>1–2× da {counts.new}</button>
            <button type="button" className={chip(group === "never")} onClick={() => setGroup("never")}>Noch nie da {counts.never}</button>
          </div>
          <div className="bk-cust-chips">
            <small>Sortieren:</small>
            <button type="button" className={chip(sort === "recent")} onClick={() => setSort("recent")}>Zuletzt da</button>
            <button type="button" className={chip(sort === "visits")} onClick={() => setSort("visits")}>Meiste Besuche</button>
            <button type="button" className={chip(sort === "name")} onClick={() => setSort("name")}>A–Z</button>
            <button type="button" className="bk-chip" style={{ marginLeft: "auto" }} onClick={exportCsv} disabled={!rows.length}>Kundenübersicht (CSV)</button>
          </div>
        </div>

        {msg && <p className="bk-card">{msg}</p>}
        {loading && <p className="bk-card">Kunden werden geladen …</p>}
        {!loading && shown.length === 0 && <p className="bk-card">Keine passenden Kunden gefunden. Kunden erscheinen hier, sobald sie bei dir gebucht haben.</p>}

        {shown.map((c) => {
          const isOpen = open === c.customer_key;
          const safeword = c.note?.safeword || c.booking_profile?.safeword;
          const tabus = c.note?.tabus || c.booking_profile?.tabus;
          const regular = c.visits_count >= 3;
          return (
            <article key={c.customer_key} className={`bk-card bk-cust ${isOpen ? "open" : ""}`}>
              <button type="button" className="bk-cust-head" onClick={() => setOpen(isOpen ? null : c.customer_key)}>
                <div>
                  <strong>{regular ? "♛ " : ""}{nameOf(c)}</strong>
                  {regular && <em className="bk-badge">Stammkunde</em>}
                  {!c.user_id && <em className="bk-badge">Gast</em>}
                  <span>
                    {c.visits_count}× dagewesen{c.last_visit ? ` · zuletzt ${dateShort(c.last_visit)}` : ""}
                    {c.next_booking ? ` · nächster Termin ${dateShort(c.next_booking)}` : ""}
                  </span>
                </div>
                <small>{isOpen ? "Schließen" : "Öffnen"}</small>
              </button>
              {!isOpen && (safeword || tabus || c.note?.special_rules) && (
                <div className="bk-cust-alert">
                  {safeword && <div><b>Safeword:</b> {safeword}</div>}
                  {tabus && <div><b>Tabus:</b> {tabus}</div>}
                  {c.note?.special_rules && <div><b className="gold">Sonderregel:</b> {c.note.special_rules}</div>}
                </div>
              )}
              {isOpen && <CustomerEditor customer={c} onSaved={load} onClose={() => setOpen(null)} />}
            </article>
          );
        })}
      </div>
    </main>
  );
}

function CustomerEditor({ customer, onSaved, onClose }: { customer: Customer; onSaved: () => Promise<void>; onClose: () => void }) {
  const p = customer.booking_profile ?? {};
  const n = customer.note ?? {};
  const [tab, setTab] = useState<"ueberblick" | "sicherheit" | "vorlieben" | "termine">("ueberblick");
  const [form, setForm] = useState<Required<{ [K in keyof Note]: string }>>({
    pseudonym: n.pseudonym ?? customer.names?.[0] ?? "",
    phone: n.phone ?? customer.phones?.[0] ?? "",
    vorlieben: n.vorlieben ?? p.vorlieben ?? "",
    tabus: n.tabus ?? p.tabus ?? "",
    gesundheit: n.gesundheit ?? p.gesundheit ?? "",
    safeword: n.safeword ?? p.safeword ?? "",
    admin_note: n.admin_note ?? "",
    special_rules: n.special_rules ?? "",
  });
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = (k: keyof Note) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (tab !== "termine" || visits) return;
    void createClient()
      .rpc("get_my_customer_bookings", { p_customer_key: customer.customer_key })
      .then(({ data, error }) => (error ? setMsg(error.message) : setVisits((data ?? []) as Visit[])));
  }, [tab, visits, customer.customer_key]);

  async function save() {
    setBusy(true);
    setMsg("");
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const clean = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null]));
    const { error } = await supabase
      .from("dom_customer_notes")
      .upsert({ owner_id: auth.user?.id, customer_key: customer.customer_key, ...clean, updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg("Gespeichert.");
    await onSaved();
  }

  const phone = form.phone.trim();
  const wa = phone ? waLink(phone) : null;
  const tabs: [typeof tab, string][] = [["ueberblick", "Überblick"], ["sicherheit", "Sicherheit"], ["vorlieben", "Vorlieben & Notizen"], ["termine", `Termine (${customer.bookings_count})`]];
  const row = (label: string, value: string, target: typeof tab, tone = "") => (
    <button type="button" className={`bk-cust-row ${tone}`} onClick={() => setTab(target)}>
      <small>{label} ✎</small>
      <span>{value || <i>nicht eingetragen</i>}</span>
    </button>
  );

  return (
    <div className="bk-cust-body">
      <div className="bk-tabs">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === "ueberblick" && (
        <>
          <div className="bk-cust-stats">
            <div><small>Besuche</small><strong>{customer.visits_count}</strong><span>{customer.bookings_count} Termine gesamt</span></div>
            <div><small>Zuletzt da</small><strong>{dateShort(customer.last_visit)}</strong></div>
            <div><small>Nächster Termin</small><strong>{dateShort(customer.next_booking)}</strong></div>
          </div>
          <div className="bk-cust-contact">
            {customer.user_id && <Link href={`/kammer?contact=${customer.user_id}`}>Nachricht schreiben</Link>}
            {wa && <a href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
            {phone && <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>Anrufen</a>}
            {customer.email && <a href={`mailto:${customer.email}`}>E-Mail</a>}
            {customer.last_booking_id && <Link href={`/kalender/buchungen?id=${customer.last_booking_id}`}>Letzte Buchung</Link>}
          </div>
          {row("Safeword", form.safeword, "sicherheit", "danger")}
          {row("Gesundheit", form.gesundheit, "sicherheit", "danger")}
          {row("Tabus", form.tabus, "sicherheit", "danger")}
          {row("Sonderregeln", form.special_rules, "vorlieben", "gold")}
          {row("Vorlieben", form.vorlieben, "vorlieben")}
          {row("Interne Notiz", form.admin_note, "vorlieben")}
        </>
      )}

      {tab === "sicherheit" && (
        <div className="bk-cust-form">
          <label>Safeword<input value={form.safeword} onChange={set("safeword")} maxLength={200} /></label>
          <label>Gesundheit (Allergien, Medikamente, Einschränkungen)<textarea rows={3} value={form.gesundheit} onChange={set("gesundheit")} /></label>
          <label>Tabus<textarea rows={3} value={form.tabus} onChange={set("tabus")} /></label>
          {(p.safeword || p.gesundheit || p.tabus) && <p className="bk-hint">Vorausgefüllt aus der letzten Buchungsanfrage. Mit „Speichern“ übernimmst du die Angaben in die Kundenkarte.</p>}
        </div>
      )}

      {tab === "vorlieben" && (
        <div className="bk-cust-form">
          <label>Name / Pseudonym<input value={form.pseudonym} onChange={set("pseudonym")} maxLength={120} /></label>
          <label>Telefon<input value={form.phone} onChange={set("phone")} maxLength={60} /></label>
          <label>Vorlieben<textarea rows={3} value={form.vorlieben} onChange={set("vorlieben")} /></label>
          <label>Sonderregeln<textarea rows={2} value={form.special_rules} onChange={set("special_rules")} /></label>
          <label>Interne Notiz<textarea rows={4} value={form.admin_note} onChange={set("admin_note")} /></label>
        </div>
      )}

      {tab === "termine" && (
        <div className="bk-cust-visits">
          {!visits && <p>Termine werden geladen …</p>}
          {visits?.length === 0 && <p>Keine Termine.</p>}
          {visits?.map((v) => (
            <Link key={v.id} href={`/kalender/buchungen?id=${v.id}`} className="bk-cust-visit">
              <div>
                <strong>{v.event_date ? formatDateLong(v.event_date) : "—"}</strong>
                <span>{v.starts_at ? `${hm(v.starts_at)}–${hm(v.ends_at ?? v.starts_at)} Uhr` : ""} · {v.session_type === "duo" ? "Duo" : "Single"}{v.price_cents ? ` · ${eur(v.price_cents)}` : ""}</span>
                {v.session_report?.activities && <span>Gemacht: {v.session_report.activities}</span>}
                {v.dom_note && <span>Notiz: {v.dom_note}</span>}
              </div>
              <em className={`bk-status ${v.status}`}>{STATUS_LABELS[v.status] ?? v.status}</em>
            </Link>
          ))}
        </div>
      )}

      {msg && <p className="bk-hint">{msg}</p>}
      {(tab === "sicherheit" || tab === "vorlieben" || tab === "ueberblick") && (
        <div className="bk-cust-actions">
          <button type="button" className="bk-chip" onClick={onClose}>Schließen</button>
          {tab !== "ueberblick" && <button type="button" className="bk-primary" disabled={busy} onClick={() => void save()}>{busy ? "Speichert …" : "Speichern"}</button>}
        </div>
      )}
    </div>
  );
}
