"use client";

import { FormEvent, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { formatDateLong } from "../../../lib/booking/pricing";
import "./booking.css";

export default function WaitlistForm({ creatorId, date, defaultName = "", defaultEmail = "" }: { creatorId: string; date: string; defaultName?: string; defaultEmail?: string }) {
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [from, setFrom] = useState("10:00");
  const [to, setTo] = useState("20:00");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<"new" | "already" | null>(null);
  const invalid = from >= to;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (invalid || !name.trim() || !email.trim()) return;
    setSaving(true);
    setError("");
    const supabase = createClient();
    const { data, error: rpcError } = await supabase.rpc("join_calendar_waitlist", {
      p_creator_id: creatorId,
      p_date: date,
      p_name: name.trim(),
      p_email: email.trim(),
      p_from: from,
      p_to: to,
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setResult(data ? "already" : "new");
  }

  if (result) {
    return (
      <div className="bk-waitlist">
        <span className="bk-eyebrow">WARTELISTE</span>
        <p>
          {result === "already"
            ? "Du stehst für diesen Tag bereits auf der Warteliste."
            : "Danke. Du bist jetzt auf der Warteliste. Wenn etwas frei wird, kann das Member of the House dich anhand deines Zeitfensters kontaktieren."}
        </p>
      </div>
    );
  }

  return (
    <form className="bk-waitlist" onSubmit={submit}>
      <span className="bk-eyebrow">WARTELISTE</span>
      <h3>Dieser Tag ist belegt</h3>
      <p>Trag dich ein, wenn du am {formatDateLong(date)} einspringen könntest. Gib bitte auch an, von wann bis wann du an diesem Tag verfügbar wärst.</p>
      <label>Name<input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>E-Mail<input required type="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <div className="bk-grid">
        <label>Verfügbar ab<input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required /></label>
        <label>Verfügbar bis<input type="time" value={to} onChange={(e) => setTo(e.target.value)} required /></label>
      </div>
      {invalid && <p className="bk-error">Die Endzeit muss nach der Startzeit liegen.</p>}
      {error && <p className="bk-error">{error}</p>}
      <button className="bk-primary" disabled={saving || invalid || !name.trim() || !email.trim()}>
        {saving ? "Wird eingetragen …" : "Auf Warteliste setzen"}
      </button>
    </form>
  );
}
