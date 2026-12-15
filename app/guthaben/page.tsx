"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import { eur } from "../../lib/calls/webrtc";
import "../telefon/telefon.css";

type Tx = { id: string; amount_cents: number; kind: string; note: string; created_at: string };
type AdminPayout = { id: string; creator_name: string; amount_cents: number; payout_details: string; status: string; created_at: string };

const KIND: Record<string, string> = { topup: "Aufladung", call: "Gespräch", tip: "Trinkgeld", refund: "Erstattung", adjustment: "Korrektur" };
const toCents = (v: string) => Math.round(Number(String(v).replace(",", ".") || 0) * 100);

export default function WalletPage() {
  const [balance, setBalance] = useState(0);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [email, setEmail] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = "/anmelden?next=/guthaben";
      return;
    }
    const { data: w } = await supabase.rpc("get_my_wallet");
    setBalance(((w as { balance_cents: number }[] | null) || [])[0]?.balance_cents || 0);
    const { data: t } = await supabase
      .from("wallet_transactions")
      .select("id,amount_cents,kind,note,created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    setTxs((t || []) as Tx[]);
    const { data: admin } = await supabase.rpc("is_platform_admin");
    setIsAdmin(Boolean(admin));
    if (admin) {
      const { data: p } = await supabase.rpc("admin_list_call_payouts");
      setPayouts((p || []) as AdminPayout[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function credit(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_credit_wallet", { p_email: email, p_amount_cents: toCents(amount), p_note: note });
    if (error) {
      setMsg(error.message);
      return;
    }
    setMsg(`Gebucht. Neues Guthaben von ${email}: ${eur(Number(data) || 0)}`);
    setAmount("");
    setNote("");
    await load();
  }

  async function setPayout(id: string, status: "paid" | "rejected") {
    const supabase = createClient();
    const note = status === "rejected" ? window.prompt("Grund für die Ablehnung (sieht das Member of the House):") || "" : "";
    const { error } = await supabase.rpc("admin_set_call_payout_status", { p_id: id, p_status: status, p_note: note });
    if (error) setMsg(error.message);
    await load();
  }

  if (loading) return <main className="hotlinePage"><div className="hotlineWrap">Wird geladen …</div></main>;

  return (
    <main className="hotlinePage">
      <div className="hotlineWrap">
        <div className="hotlineHead">
          <Link href="/dashboard">← Zum Dashboard</Link>
          <span>GUTHABEN</span>
          <h1>{eur(balance)}</h1>
          <p>Mit deinem Guthaben bezahlst du Telefonate, Videoanrufe und Trinkgeld. Abgerechnet wird pro angefangener Minute, nur solange das Gespräch läuft.</p>
        </div>
        {msg && <p className="hotlineMsg">{msg}</p>}

        <section className="hotlineCard">
          <span>AUFLADEN</span>
          <h2>Guthaben aufladen</h2>
          <p>
            Die Online-Zahlung wird gerade angebunden. Bis dahin lädt das House-of-Doms-Team dein Guthaben nach deiner Zahlung manuell auf.
            Melde dich dafür beim House-of-Doms-Team und nenne die E-Mail-Adresse deines Kontos und den gewünschten Betrag.
          </p>
        </section>

        <section className="hotlineCard">
          <span>VERLAUF</span>
          <h2>Letzte Buchungen</h2>
          {txs.length === 0 ? (
            <p>Noch keine Buchungen.</p>
          ) : (
            <ul className="hotlineList">
              {txs.map((t) => (
                <li key={t.id}>
                  <span>
                    {KIND[t.kind] || t.kind}
                    {t.note ? ` · ${t.note}` : ""}
                    <br />
                    <small>{new Date(t.created_at).toLocaleString("de-DE")}</small>
                  </span>
                  <strong className={t.amount_cents >= 0 ? "plus" : "minus"}>{t.amount_cents >= 0 ? "+" : ""}{eur(t.amount_cents)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>

        {isAdmin && (
          <>
            <form className="hotlineCard wide" onSubmit={credit}>
              <span>ADMIN</span>
              <h2>Guthaben buchen</h2>
              <p>Nach Zahlungseingang hier aufladen. Negativer Betrag = Korrektur.</p>
              <div className="hotlineGrid">
                <label>E-Mail des Kontos<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
                <label>Betrag (€)<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
                <label className="span2">Notiz<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. PayPal vom 05.12." /></label>
              </div>
              <button className="hotlineBtn gold">Buchen</button>
            </form>
            <section className="hotlineCard wide">
              <span>ADMIN</span>
              <h2>Auszahlungen an Members of the House</h2>
              {payouts.length === 0 ? (
                <p>Keine Auszahlungen.</p>
              ) : (
                <ul className="hotlineList">
                  {payouts.map((p) => (
                    <li key={p.id}>
                      <span>
                        <strong>{p.creator_name}</strong> · {eur(p.amount_cents)}
                        <br />
                        <small>{p.payout_details} · {new Date(p.created_at).toLocaleDateString("de-DE")}</small>
                      </span>
                      {p.status === "requested" ? (
                        <span className="hotlineRow">
                          <button className="hotlineBtn green" onClick={() => void setPayout(p.id, "paid")}>Ausgezahlt</button>
                          <button className="hotlineBtn ghost" onClick={() => void setPayout(p.id, "rejected")}>Ablehnen</button>
                        </span>
                      ) : (
                        <small>{p.status === "paid" ? "ausgezahlt" : "abgelehnt"}</small>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
