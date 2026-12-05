"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { eur } from "../../../lib/calls/webrtc";
import "../../telefon/telefon.css";

type CallProfile = {
  creator_id: string; display_name: string; phone_enabled: boolean; video_enabled: boolean;
  phone_price_cents: number; video_price_cents: number; min_balance_minutes: number; tips_enabled: boolean;
  is_online: boolean; is_busy: boolean; availability_note: string; premium_number: string | null; premium_number_price: string;
};

/** Telefon-/Video-Bereich auf der öffentlichen Domina-Seite. Zeigt nichts, wenn nichts angeboten wird. */
export default function CallSection({ creatorId }: { creatorId: string }) {
  const [p, setP] = useState<CallProfile | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const { data } = await createClient().rpc("get_creator_call_profile", { p_creator_id: creatorId });
      if (!stop) setP(((data as CallProfile[] | null) || [])[0] || null);
    };
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [creatorId]);

  if (!p) return null;

  async function call(mode: "phone" | "video") {
    setMsg("");
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.href = `/anmelden?next=${encodeURIComponent(window.location.pathname)}`;
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("start_call", { p_creator_id: creatorId, p_mode: mode });
    setBusy(false);
    if (error) {
      setMsg(error.message);
      return;
    }
    window.location.href = `/anruf/${data}`;
  }

  const canCall = p.is_online && !p.is_busy;
  const status = !p.is_online ? "Gerade nicht erreichbar" : p.is_busy ? "Gerade im Gespräch" : "Jetzt erreichbar";

  return (
    <section id="anrufen" className="publicSection">
      <span>TELEFON & VIDEO</span>
      <h3>Direkt mit {p.display_name} sprechen</h3>
      <div className="callOffer">
        {(p.phone_enabled || p.video_enabled) && (
          <>
            <p><i className={`onlineDot ${canCall ? "on" : ""}`} />{status}{p.availability_note ? ` · ${p.availability_note}` : ""}</p>
            <div className="hotlineRow">
              {p.phone_enabled && (
                <button className="hotlineBtn gold" disabled={!canCall || busy} onClick={() => void call("phone")}>
                  Anrufen · {eur(p.phone_price_cents)}/Min.
                </button>
              )}
              {p.video_enabled && (
                <button className="hotlineBtn" disabled={!canCall || busy} onClick={() => void call("video")}>
                  Videoanruf · {eur(p.video_price_cents)}/Min.
                </button>
              )}
            </div>
            <small>
              Abrechnung pro angefangener Minute über dein <a href="/guthaben">Guthaben</a>. Zum Start brauchst du Guthaben für mindestens{" "}
              {p.min_balance_minutes} Minuten. Anrufe laufen im Browser, dafür werden Mikrofon{p.video_enabled ? " und Kamera" : ""} benötigt. Nur für Erwachsene.
            </small>
          </>
        )}
        {p.premium_number && (
          <div className="premiumLine">
            <small>Oder klassisch per Telefon:</small>
            <br />
            <a href={`tel:${p.premium_number.replace(/[^0-9+]/g, "")}`}><strong>{p.premium_number}</strong></a>
            <br />
            <small>{p.premium_number_price}</small>
          </div>
        )}
        {msg && <p className="formMessage">{msg}</p>}
      </div>
    </section>
  );
}
