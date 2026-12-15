"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "../../../lib/supabase/client";
import { formatDateLong, hm } from "../../../lib/booking/pricing";
import "../../kalender/booking/booking.css";

type Req = { domina: string; event_date: string; starts_at: string; ends_at: string; duration_minutes: number | null; studio: string; status: string; duo_reply: string | null; duo_reply_note: string | null };

/** Antwort-Link für die Duo-Kollegin (ohne Konto): nur Termin und Ort, keine Kundendaten. */
export default function DuoReplyPage() {
  const params = useParams<{ token: string }>();
  const token = String(params?.token || "");
  const [req, setReq] = useState<Req | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await createClient().rpc("get_duo_request", { p_token: token });
    setReq(((data || [])[0] as Req) ?? null);
    setLoaded(true);
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  async function answer(accept: boolean) {
    setBusy(true);
    setMsg("");
    const { error } = await createClient().rpc("answer_duo_request", { p_token: token, p_accept: accept, p_note: note });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(accept ? "Danke! Deine Zusage ist angekommen." : "Danke! Deine Absage ist angekommen.");
    await load();
  }

  return (
    <main style={{ minHeight: "100vh", background: "#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <section className="bk-card" style={{ maxWidth: 560, margin: "0 auto", display: "grid", gap: 12 }}>
        <span className="bk-eyebrow">HOUSE OF DOMS · DUO-ANFRAGE</span>
        {!loaded ? <p>Wird geladen …</p> : !req ? <p>Dieser Link ist ungültig oder abgelaufen.</p> : (
          <>
            <h1 style={{ font: "32px Georgia,serif", margin: 0 }}>Duo-Session mit {req.domina}</h1>
            <p style={{ margin: 0 }}>
              <b>{formatDateLong(req.event_date)}</b><br />
              {hm(req.starts_at)}–{hm(req.ends_at)} Uhr{req.duration_minutes ? ` · ${req.duration_minutes} Min.` : ""}<br />
              {req.studio}
            </p>
            {req.duo_reply && <p className="bk-note">Deine Antwort: {req.duo_reply === "yes" ? "Passt" : "Passt nicht"}{req.duo_reply_note ? ` · ${req.duo_reply_note}` : ""}. Du kannst sie unten ändern.</p>}
            {["declined", "cancelled", "completed"].includes(req.status) ? <p className="bk-hint">Diese Anfrage ist nicht mehr offen.</p> : (
              <>
                <label style={{ display: "grid", gap: 6, color: "#aaa1ae", fontSize: 13 }}>Nachricht an {req.domina} (optional)
                  <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} style={{ padding: 10, background: "#141118", border: "1px solid #30283a", color: "#f7f2f8", borderRadius: 10 }} />
                </label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="bk-primary" disabled={busy} onClick={() => void answer(true)}>Passt, ich bin dabei</button>
                  <button type="button" className="bk-status" style={{ cursor: "pointer", padding: "10px 14px" }} disabled={busy} onClick={() => void answer(false)}>Passt leider nicht</button>
                </div>
              </>
            )}
            {msg && <p className="bk-note">{msg}</p>}
          </>
        )}
      </section>
    </main>
  );
}
