"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import "../auszahlungen/payouts.css";
import "../agentur/agentur.css";

type Geworben = { display_name: string; role: string; created_at: string; bonus_paid_at: string | null };
const ROLLE: Record<string, string> = { dom: "Member of the House", domina: "Member of the House", switch: "Switch", sub: "Sub", sklave: "Sub" };

export default function WerbenPage() {
  const [state, setState] = useState<"loading" | "denied" | "ready">("loading");
  const [code, setCode] = useState("");
  const [liste, setListe] = useState<Geworben[]>([]);
  const [kopiert, setKopiert] = useState(false);

  useEffect(() => {
    (async () => {
      const s = createClient();
      const { data: auth } = await s.auth.getUser();
      if (!auth.user) { window.location.href = "/anmelden?next=/werben"; return; }
      const { data: c } = await s.rpc("my_referral_code");
      if (!c) { setState("denied"); return; }
      setCode(String(c));
      const { data } = await s.rpc("my_referrals");
      setListe((data || []) as Geworben[]);
      setState("ready");
    })();
  }, []);

  if (state === "loading") return <main className="poPage"><p>Wird geladen …</p></main>;
  if (state === "denied") return <main className="poPage"><p>Dieser Bereich ist nur für Members of the House.</p></main>;

  const link = `${typeof window !== "undefined" ? window.location.origin : "https://www.house-of-doms.com"}/fuer-dominas?ref=${code}`;
  const text = `Ich bin auf House of Doms – der Plattform für Members of the House mit Studio-Kalender, Content, Memberships und Langzeiterziehung. Melde dich über meinen Link an: ${link}`;
  const kopieren = async () => { await navigator.clipboard.writeText(link).catch(() => {}); setKopiert(true); setTimeout(() => setKopiert(false), 2000); };
  const domCount = liste.filter((x) => ["dom", "domina", "switch"].includes(x.role)).length;

  return (
    <main className="poPage">
      <header className="poHero">
        <Link href="/hub">← Creator-Bereich</Link>
        <span className="poEyebrow">MEMBERS WERBEN MEMBERS</span>
        <h1>Hol deine Kolleginnen ins House.</h1>
        <p>Teile deinen persönlichen Link. Wer sich darüber neu anmeldet, wird dir zugeordnet. Für jedes geworbene Member of the House bekommst du 50 € Bonus von House of Doms.</p>
      </header>

      <section className="poStats" style={{ maxWidth: 1000 }}>
        <article><span>Geworben</span><strong>{liste.length}</strong></article>
        <article><span>davon Members of the House</span><strong>{domCount}</strong></article>
        <article><span>Bonus ausgezahlt</span><strong>{liste.filter((x) => x.bonus_paid_at).length}</strong></article>
        <article><span>Bonus offen</span><strong>{liste.filter((x) => !x.bonus_paid_at && ["dom", "domina", "switch"].includes(x.role)).length}</strong></article>
      </section>

      <section className="poCard agCard">
        <h2>Dein Link</h2>
        <div className="agFelder" style={{ gridTemplateColumns: "1fr auto", alignItems: "end" }}>
          <label>Empfehlungslink<input readOnly value={link} onFocus={(e) => e.target.select()} /></label>
          <button className="poPrimary" onClick={kopieren} style={{ marginBottom: 12 }}>{kopiert ? "Kopiert ✓" : "Link kopieren"}</button>
        </div>
        <p className="agHint">Teilen per{" "}
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" style={{ color: "#c8a85e" }}>WhatsApp</a>{" · "}
          <a href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Komm zu House of Doms")}`} target="_blank" rel="noreferrer" style={{ color: "#c8a85e" }}>Telegram</a>{" · "}
          <a href={`mailto:?subject=${encodeURIComponent("House of Doms")}&body=${encodeURIComponent(text)}`} style={{ color: "#c8a85e" }}>E-Mail</a>
        </p>
        <small className="poHint">Bist du bei der Agentur angemeldet und deine Geworbene setzt später auch den Agentur-Haken, wird sie dir dort ebenfalls zugeordnet.</small>

        <h2>Deine Geworbenen</h2>
        {liste.length === 0 ? <p className="poEmpty">Noch niemand. Teile deinen Link in deinen Gruppen und Netzwerken.</p> : (
          <ul className="poList">
            {liste.map((x, i) => (
              <li key={i}>
                <div><strong>{x.display_name}</strong><small>{ROLLE[x.role] ?? x.role} · seit {new Date(x.created_at).toLocaleDateString("de-DE")}</small></div>
                <div><small>{x.bonus_paid_at ? `50 € Bonus ausgezahlt am ${new Date(x.bonus_paid_at).toLocaleDateString("de-DE")}` : ["dom", "domina", "switch"].includes(x.role) ? "50 € Bonus offen" : "–"}</small></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
