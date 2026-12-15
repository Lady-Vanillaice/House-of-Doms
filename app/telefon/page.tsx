"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import { createRinger, eur } from "../../lib/calls/webrtc";
import "./telefon.css";

type Settings = {
  phone_enabled: boolean;
  video_enabled: boolean;
  phone_price_cents: number;
  video_price_cents: number;
  min_balance_minutes: number;
  tips_enabled: boolean;
  is_available: boolean;
  availability_note: string;
  premium_number: string | null;
  premium_number_price: string;
};
type Incoming = { id: string; mode: "phone" | "video"; caller_name: string; price_per_minute_cents: number; created_at: string };
type Earnings = {
  total_net_cents: number; total_gross_cents: number; total_fee_cents: number; paid_out_cents: number;
  requested_cents: number; available_cents: number; calls_count: number; minutes_total: number; tips_net_cents: number;
};
type Payout = { id: string; amount_cents: number; status: string; created_at: string; admin_note: string };

const DEFAULTS: Settings = {
  phone_enabled: false, video_enabled: false, phone_price_cents: 199, video_price_cents: 299,
  min_balance_minutes: 3, tips_enabled: true, is_available: false, availability_note: "",
  premium_number: null, premium_number_price: "",
};
const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const toCents = (v: string) => Math.round(Number(String(v).replace(",", ".") || 0) * 100);

export default function HotlineSettingsPage() {
  const [uid, setUid] = useState("");
  const [isCreator, setIsCreator] = useState(false);
  const [loading, setLoading] = useState(true);
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [phonePrice, setPhonePrice] = useState("1,99");
  const [videoPrice, setVideoPrice] = useState("2,99");
  const [fees, setFees] = useState({ call: 30, tip: 10 });
  const [incoming, setIncoming] = useState<Incoming[]>([]);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutDetails, setPayoutDetails] = useState("");
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const ringer = useRef<ReturnType<typeof createRinger> | null>(null);
  const notified = useRef(new Set<string>());

  const loadEarnings = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase.rpc("get_my_call_earnings");
    setEarnings(((data as Earnings[] | null) || [])[0] || null);
    const { data: p } = await supabase
      .from("creator_payout_requests")
      .select("id,amount_cents,status,created_at,admin_note")
      .order("created_at", { ascending: false })
      .limit(20);
    setPayouts((p || []) as Payout[]);
  }, []);

  useEffect(() => {
    void (async () => {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        window.location.href = "/anmelden?next=/telefon";
        return;
      }
      setUid(auth.user.id);
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
      const role = String(profile?.role || "").toLowerCase();
      const creator = ["dom", "domina", "switch"].includes(role);
      setIsCreator(creator);
      if (!creator) {
        setLoading(false);
        return;
      }
      const { data } = await supabase.from("domina_call_settings").select("*").eq("creator_id", auth.user.id).maybeSingle();
      const next = { ...DEFAULTS, ...((data as Partial<Settings>) || {}) };
      setS(next);
      setPhonePrice(euroInput(next.phone_price_cents));
      setVideoPrice(euroInput(next.video_price_cents));
      const { data: f } = await supabase.from("platform_call_fees").select("call_fee_percent,tip_fee_percent").maybeSingle();
      if (f) setFees({ call: Number(f.call_fee_percent), tip: Number(f.tip_fee_percent) });
      await loadEarnings();
      setLoading(false);
    })();
    ringer.current = createRinger();
    return () => ringer.current?.stop();
  }, [loadEarnings]);

  // Solange die Seite offen ist und die Domina erreichbar ist: online melden und auf Anrufe achten.
  useEffect(() => {
    if (!isCreator || !s.is_available) return;
    const supabase = createClient();
    let stop = false;
    const ping = () => void supabase.rpc("call_presence_ping");
    const poll = async () => {
      const { data } = await supabase.rpc("get_my_incoming_calls");
      if (stop) return;
      const list = (data || []) as Incoming[];
      setIncoming(list);
      if (list.length) {
        ringer.current?.start();
        for (const call of list) {
          if (notified.current.has(call.id)) continue;
          notified.current.add(call.id);
          void showNotification(call);
        }
      } else ringer.current?.stop();
    };
    ping();
    void poll();
    const pingTimer = setInterval(ping, 60_000);
    const pollTimer = setInterval(() => void poll(), 3_000);
    return () => {
      stop = true;
      clearInterval(pingTimer);
      clearInterval(pollTimer);
      ringer.current?.stop();
    };
  }, [isCreator, s.is_available]);

  async function showNotification(call: Incoming) {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const title = call.mode === "video" ? "Eingehender Videoanruf" : "Eingehender Anruf";
    const options = { body: `${call.caller_name} ruft dich an.`, tag: call.id, requireInteraction: true, data: { url: `/anruf/${call.id}` } };
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) await reg.showNotification(title, options);
      else new Notification(title, options);
    } catch {
      /* Benachrichtigung ist optional */
    }
  }

  async function save(next: Settings, text?: string) {
    setSaving(true);
    setMsg("");
    const supabase = createClient();
    const row = {
      creator_id: uid,
      phone_enabled: next.phone_enabled,
      video_enabled: next.video_enabled,
      phone_price_cents: toCents(phonePrice),
      video_price_cents: toCents(videoPrice),
      min_balance_minutes: next.min_balance_minutes,
      tips_enabled: next.tips_enabled,
      is_available: next.is_available,
      last_seen_at: next.is_available ? new Date().toISOString() : null,
      availability_note: next.availability_note.trim(),
      premium_number: next.premium_number?.trim() || null,
      premium_number_price: next.premium_number_price.trim(),
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from("domina_call_settings").upsert(row);
    setSaving(false);
    if (error) {
      setMsg(
        error.message.includes("premium_number_needs_price")
          ? "Bitte gib zur 0900-Nummer den Minutenpreis an (Pflicht)."
          : error.message.includes("premium_number_format")
            ? "Die 0900-Nummer hat ein ungültiges Format."
            : error.message.includes("price_cents")
              ? "Minutenpreise müssen zwischen 0,50 € und 20,00 € liegen."
              : `Speichern fehlgeschlagen: ${error.message}`,
      );
      return false;
    }
    setS({ ...next, phone_price_cents: row.phone_price_cents, video_price_cents: row.video_price_cents });
    setMsg(text || "Gespeichert.");
    return true;
  }

  async function toggleOnline() {
    ringer.current?.unlock();
    const goingOnline = !s.is_available;
    if (goingOnline && !s.phone_enabled && !s.video_enabled) {
      setMsg("Schalte zuerst Telefon oder Video ein.");
      return;
    }
    if (goingOnline && typeof Notification !== "undefined" && Notification.permission === "default") {
      await Notification.requestPermission().catch(() => {});
    }
    await save({ ...s, is_available: goingOnline }, goingOnline ? "Du bist jetzt erreichbar. Lass diese Seite offen." : "Du bist jetzt nicht mehr erreichbar.");
  }

  async function decline(id: string) {
    const supabase = createClient();
    await supabase.rpc("end_call", { p_call_id: id });
    setIncoming((list) => list.filter((c) => c.id !== id));
    ringer.current?.stop();
  }

  async function requestPayout(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    const supabase = createClient();
    const { error } = await supabase.rpc("request_call_payout", { p_amount_cents: toCents(payoutAmount), p_details: payoutDetails });
    if (error) {
      setMsg(error.message);
      return;
    }
    setPayoutAmount("");
    setMsg("Auszahlung angefordert. Die Plattform überweist sie in Kürze.");
    await loadEarnings();
  }

  if (loading) return <main className="hotlinePage"><div className="hotlineWrap">Wird geladen …</div></main>;
  if (!isCreator) {
    return (
      <main className="hotlinePage">
        <div className="hotlineWrap">
          <div className="hotlineHead">
            <span>HOTLINE</span>
            <h1>Telefon & Video</h1>
            <p>Dieser Bereich ist für Members of the House. Als Kund:in rufst du ein Member of the House direkt auf seiner Seite an. Dein Guthaben findest du unter <Link href="/guthaben">Guthaben</Link>.</p>
          </div>
        </div>
      </main>
    );
  }

  const net = (cents: number, pct: number) => eur(Math.round(cents * (1 - pct / 100)));

  return (
    <main className="hotlinePage">
      <div className="hotlineWrap">
        <div className="hotlineHead">
          <Link href="/dashboard">← Zum Dashboard</Link>
          <span>HOTLINE · TELEFON & VIDEO</span>
          <h1>Deine Hotline</h1>
          <p>
            Kund:innen rufen dich über deine Seite an und zahlen pro angefangener Minute aus ihrem Guthaben. Du nimmst hier in der
            House-of-Doms-App auf deinem Arbeitshandy ab. Tipp: Installiere House of Doms als App und lass diese Seite offen, solange du
            erreichbar bist.
          </p>
        </div>
        {msg && <p className="hotlineMsg">{msg}</p>}

        {incoming.map((call) => (
          <section className="hotlineCard incoming" key={call.id}>
            <span>{call.mode === "video" ? "VIDEOANRUF" : "ANRUF"}</span>
            <h2>{call.caller_name} ruft an</h2>
            <p>{eur(call.price_per_minute_cents)} pro Minute · du bekommst {net(call.price_per_minute_cents, fees.call)} pro Minute</p>
            <div className="hotlineRow">
              <Link className="hotlineBtn green" href={`/anruf/${call.id}?annehmen=1`} onClick={() => ringer.current?.stop()}>Annehmen</Link>
              <button className="hotlineBtn ghost" onClick={() => void decline(call.id)}>Ablehnen</button>
            </div>
          </section>
        ))}

        <section className="hotlineCard">
          <span>STATUS</span>
          <h2><i className={`onlineDot ${s.is_available ? "on" : ""}`} />{s.is_available ? "Erreichbar" : "Nicht erreichbar"}</h2>
          <p>{s.is_available ? "Anrufe kommen hier an, solange diese Seite offen ist." : "Niemand kann dich gerade über die Plattform anrufen."}</p>
          <label>Hinweis für Anrufer:innen (optional)
            <input value={s.availability_note} maxLength={140} onChange={(e) => setS({ ...s, availability_note: e.target.value })} placeholder="z. B. Heute bis 23 Uhr erreichbar" />
          </label>
          <button className={`hotlineBtn ${s.is_available ? "ghost" : "gold"}`} onClick={() => void toggleOnline()} disabled={saving}>
            {s.is_available ? "Offline gehen" : "Jetzt erreichbar sein"}
          </button>
        </section>

        <section className="hotlineCard">
          <span>VERDIENST</span>
          <h2>{eur(earnings?.total_net_cents || 0)}</h2>
          <div className="hotlineStats">
            <div><small>Auszahlbar</small><strong>{eur(earnings?.available_cents || 0)}</strong></div>
            <div><small>Gespräche</small><strong>{earnings?.calls_count || 0}</strong></div>
            <div><small>Minuten</small><strong>{earnings?.minutes_total || 0}</strong></div>
            <div><small>Trinkgeld</small><strong>{eur(earnings?.tips_net_cents || 0)}</strong></div>
          </div>
          <p>Plattform-Provision: {fees.call} % auf Minuten, {fees.tip} % auf Trinkgeld. Angezeigt ist dein Anteil.</p>
        </section>

        <form
          className="hotlineCard wide"
          onSubmit={(e) => {
            e.preventDefault();
            void save(s);
          }}
        >
          <span>EINSTELLUNGEN</span>
          <h2>Was bietest du an?</h2>
          <div className="hotlineGrid">
            <div>
              <label className="check"><input type="checkbox" checked={s.phone_enabled} onChange={(e) => setS({ ...s, phone_enabled: e.target.checked })} /> Telefonate anbieten</label>
              <label>Preis pro Minute Telefon (€)
                <input inputMode="decimal" value={phonePrice} onChange={(e) => setPhonePrice(e.target.value)} />
              </label>
              <small>Du bekommst {net(toCents(phonePrice), fees.call)} pro Minute.</small>
            </div>
            <div>
              <label className="check"><input type="checkbox" checked={s.video_enabled} onChange={(e) => setS({ ...s, video_enabled: e.target.checked })} /> Videoanrufe anbieten</label>
              <label>Preis pro Minute Video (€)
                <input inputMode="decimal" value={videoPrice} onChange={(e) => setVideoPrice(e.target.value)} />
              </label>
              <small>Du bekommst {net(toCents(videoPrice), fees.call)} pro Minute.</small>
            </div>
            <div>
              <label className="check"><input type="checkbox" checked={s.tips_enabled} onChange={(e) => setS({ ...s, tips_enabled: e.target.checked })} /> Trinkgeld erlauben</label>
              <label>Mindestguthaben zum Anrufen (Minuten)
                <input type="number" min={1} max={60} value={s.min_balance_minutes} onChange={(e) => setS({ ...s, min_balance_minutes: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })} />
              </label>
            </div>
            <div>
              <label>Eigene 0900-Nummer (optional)
                <input value={s.premium_number || ""} onChange={(e) => setS({ ...s, premium_number: e.target.value })} placeholder="0900 5 123456" />
              </label>
              <label>Preisangabe zur 0900-Nummer (Pflicht, wenn Nummer angegeben)
                <input value={s.premium_number_price} onChange={(e) => setS({ ...s, premium_number_price: e.target.value })} placeholder="1,99 €/Min. aus dem dt. Festnetz, Mobilfunk ggf. abweichend" />
              </label>
              <small>Die 0900-Nummer läuft über deinen eigenen Anbieter und wird auf deiner Seite nur angezeigt.</small>
            </div>
          </div>
          <button className="hotlineBtn gold" disabled={saving}>{saving ? "Speichert …" : "Einstellungen speichern"}</button>
        </form>

        <form className="hotlineCard wide" onSubmit={requestPayout}>
          <span>AUSZAHLUNG</span>
          <h2>Verdienst auszahlen lassen</h2>
          <p>Ab 10 €. Auszahlbar sind gerade {eur(earnings?.available_cents || 0)}.</p>
          <div className="hotlineGrid">
            <label>Betrag (€)<input inputMode="decimal" value={payoutAmount} onChange={(e) => setPayoutAmount(e.target.value)} required /></label>
            <label>Wohin? (IBAN + Name oder PayPal)<input value={payoutDetails} onChange={(e) => setPayoutDetails(e.target.value)} required /></label>
          </div>
          <button className="hotlineBtn">Auszahlung anfordern</button>
          {payouts.length > 0 && (
            <ul className="hotlineList" style={{ marginTop: 14 }}>
              {payouts.map((p) => (
                <li key={p.id}>
                  <span>{new Date(p.created_at).toLocaleDateString("de-DE")} · {eur(p.amount_cents)}</span>
                  <small>{p.status === "paid" ? "ausgezahlt" : p.status === "rejected" ? `abgelehnt${p.admin_note ? `: ${p.admin_note}` : ""}` : "angefordert"}</small>
                </li>
              ))}
            </ul>
          )}
        </form>
      </div>
    </main>
  );
}
