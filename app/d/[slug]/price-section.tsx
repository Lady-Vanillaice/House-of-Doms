"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { durationLabel, eur, normalizePrices, restTimePriceCents, sessionPriceCents, type BookingProfile, type RestTimeKind, type SessionType } from "../../../lib/booking/pricing";

type Pkg = { id: string; title: string; description: string; items: string[]; price_cents: number; compare_cents: number | null; validity_text: string };

/** Preisrechner (aus den Buchungseinstellungen) und feste Pakete auf der Homepage. */
export default function PriceSection({ slug, ownerId, showCalculator, bookingHref, onPackage }: { slug: string; ownerId: string; showCalculator: boolean; bookingHref: string; onPackage: (title: string) => void }) {
  const [profile, setProfile] = useState<BookingProfile | null>(null);
  const [pkgs, setPkgs] = useState<Pkg[]>([]);
  const [minutes, setMinutes] = useState(60), [type, setType] = useState<SessionType>("single"), [rest, setRest] = useState(0), [restKind, setRestKind] = useState<RestTimeKind>("unbeaufsichtigt");

  useEffect(() => {
    const s = createClient();
    void s.rpc("get_site_packages", { p_slug: slug }).then(({ data }) => setPkgs((data || []) as Pkg[]));
    if (showCalculator) void s.rpc("get_creator_booking_profile", { p_creator_id: ownerId }).then(({ data }) => {
      const p = (data || [])[0] as BookingProfile | undefined;
      if (p) { setProfile({ ...p, session_prices: normalizePrices(p.session_prices) }); const d = p.offered_durations?.length ? p.offered_durations : [60]; setMinutes(d.includes(60) ? 60 : d[0]); }
    });
  }, [slug, ownerId, showCalculator]);

  const durations = useMemo(() => (profile?.offered_durations?.length ? [...profile.offered_durations].sort((a, b) => a - b) : []), [profile]);
  const session = profile ? sessionPriceCents(profile, minutes, type) : 0;
  const restCents = profile && profile.rest_time_enabled ? restTimePriceCents(profile, rest, restKind) : 0;
  if (!pkgs.length && !(showCalculator && profile)) return null;

  return <section id="preise" className="publicSection priceSection"><span>PREISE & PAKETE</span><h3>Was kostet meine Session?</h3>
    {showCalculator && profile && <div className="calcBox">
      <div className="calcFields">
        <label>Dauer<select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{durations.map((d) => <option key={d} value={d}>{durationLabel(d)}</option>)}</select></label>
        <label>Art<select value={type} onChange={(e) => setType(e.target.value as SessionType)}><option value="single">Einzel-Session</option><option value="duo">Duo (zwei Dominas)</option></select></label>
        {profile.rest_time_enabled && <label>Liegezeit (optional)<select value={rest} onChange={(e) => setRest(Number(e.target.value))}><option value={0}>keine</option>{[30, 60, 120, 180, 240, 360, 480].map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}</select></label>}
        {profile.rest_time_enabled && rest > 0 && <label>Liegezeit-Art<select value={restKind} onChange={(e) => setRestKind(e.target.value as RestTimeKind)}><option value="unbeaufsichtigt">unbeaufsichtigt</option><option value="beaufsichtigt">beaufsichtigt</option></select></label>}
      </div>
      <div className="calcSum">
        <div><small>Session</small><b>{eur(session)}</b></div>
        {restCents > 0 && <div><small>Liegezeit</small><b>{eur(restCents)}</b></div>}
        <div className="calcTotal"><small>Gesamt</small><strong>{eur(session + restCents)}</strong></div>
        <a className="cta" href={bookingHref}>Termin anfragen</a>
      </div>
      <p className="calcHint">Richtwert nach den aktuellen Preisen. Der verbindliche Preis steht bei der Buchung.</p>
    </div>}
    {pkgs.length > 0 && <div className="pkgGrid">{pkgs.map((p) => <article key={p.id}>
      <h4>{p.title}</h4>{p.description && <p>{p.description}</p>}
      {p.items.length > 0 && <ul>{p.items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      <div className="pkgPrice">{p.compare_cents ? <s>{eur(p.compare_cents)}</s> : null}<strong>{eur(p.price_cents)}</strong>{p.compare_cents ? <em>Du sparst {eur(p.compare_cents - p.price_cents)}</em> : null}</div>
      {p.validity_text && <small>{p.validity_text}</small>}
      <button className="cta" onClick={() => onPackage(p.title)}>Paket anfragen</button>
    </article>)}</div>}
  </section>;
}
