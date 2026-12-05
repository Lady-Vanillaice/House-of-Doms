"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "../../../lib/supabase/client";
import BookingCalendar from "../../kalender/booking/booking-calendar";
import MyBookings from "../../kalender/booking/my-bookings";
import { BookingProfile, durationLabel, eur, normalizePrices } from "../../../lib/booking/pricing";
import { CreatorExtras, LONGTERM_PACKAGES, normalizeExtras, PREP_MIN_DAYS, PREP_PACKAGES, prepMessagesLabel } from "../../../lib/booking/extras";
import "../../kalender/booking/booking.css";

type Site = { owner_id: string; slug: string; display_name: string; headline: string; location_text: string };

export default function PublicBookingPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params?.slug || "").toLowerCase();
  const [site, setSite] = useState<Site | null>(null);
  const [profile, setProfile] = useState<BookingProfile | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [extras, setExtras] = useState<CreatorExtras | null>(null);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      setLoggedIn(Boolean(auth.user));
      const { data } = await supabase
        .from("domina_sites")
        .select("owner_id,slug,display_name,headline,location_text")
        .eq("slug", slug)
        .eq("is_published", true)
        .maybeSingle();
      const found = (data || null) as Site | null;
      setSite(found);
      if (found) {
        document.title = `Termin buchen | ${found.display_name} | House of Doms`;
        const { data: rows } = await supabase.rpc("get_creator_booking_profile", { p_creator_id: found.owner_id });
        const row = (rows || [])[0] as BookingProfile | undefined;
        if (row) setProfile({ ...row, session_prices: normalizePrices(row.session_prices) });
        const { data: ex } = await supabase.rpc("get_creator_extras", { p_creator_id: found.owner_id });
        setExtras(normalizeExtras((ex || [])[0]));
      }
      setLoading(false);
    })();
  }, [slug]);

  return (
    <main style={{ minHeight: "100vh", background: "radial-gradient(circle at 80% 0,#261633 0,transparent 32%),#09080c", color: "#f7f2f8", padding: "110px 16px 40px", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <header style={{ maxWidth: 1440, margin: "0 auto 24px" }}>
        <Link href={site ? `/d/${site.slug}` : "/discover"} style={{ color: "#d6b56a", textDecoration: "none" }}>← Zurück zum Profil</Link>
        <span className="bk-eyebrow" style={{ marginTop: 18 }}>HOUSE OF DOMS · TERMIN BUCHEN</span>
        <h1 style={{ font: "44px Georgia,serif", margin: "8px 0" }}>{site ? site.display_name : "Termin buchen"}</h1>
        {site?.headline && <p style={{ color: "#aaa1ae", margin: 0 }}>{site.headline}</p>}
        {!loggedIn && site && (
          <p style={{ color: "#aaa1ae", marginTop: 12 }}>
            Freie Termine siehst du ohne Anmeldung. Zum Anfragen meldest du dich an: <Link href={`/anmelden?next=/buchen/${slug}`} style={{ color: "#d6b56a" }}>Anmelden</Link>
          </p>
        )}
      </header>

      {loading ? (
        <section className="bk-card" style={{ maxWidth: 1440, margin: "0 auto" }}>Wird geladen …</section>
      ) : !site ? (
        <section className="bk-card" style={{ maxWidth: 1440, margin: "0 auto" }}>
          <h2>Seite nicht gefunden</h2>
          <p>Diese Buchungsseite ist nicht veröffentlicht.</p>
        </section>
      ) : (
        <>
          <BookingCalendar creatorId={site.owner_id} loginNext={`/buchen/${slug}`} />
          {loggedIn && <MyBookings />}
          {profile && <PriceList profile={profile} />}
          {extras && (extras.prep_enabled || extras.longterm_enabled) && <ExtraPackages extras={extras} ownerId={site.owner_id} loggedIn={loggedIn} slug={slug} />}
        </>
      )}
    </main>
  );
}

function PriceList({ profile }: { profile: BookingProfile }) {
  return (
    <section className="bk-card" style={{ maxWidth: 1440, margin: "18px auto 0" }}>
      <span className="bk-eyebrow">PREISE</span>
      <div className="bk-grid" style={{ marginTop: 12 }}>
        {profile.session_prices.map((p) => (
          <div key={p.minutes} className="bk-slot" style={{ flexDirection: "column", alignItems: "flex-start" }}>
            <span>{durationLabel(p.minutes)}</span>
            <strong style={{ font: "24px Georgia,serif", color: "#d6b56a" }}>{eur(p.price_cents)}</strong>
          </div>
        ))}
        <div className="bk-slot" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Duo-Session</span>
          <strong style={{ font: "24px Georgia,serif", color: "#d6b56a" }}>{eur(profile.duo_hourly_price_cents)}</strong>
          <span>je angefangener Stunde &amp; Domina</span>
        </div>
        {profile.rest_time_enabled && (
          <div className="bk-slot" style={{ flexDirection: "column", alignItems: "flex-start" }}>
            <span>Liegezeit</span>
            <strong style={{ font: "20px Georgia,serif", color: "#d6b56a" }}>{eur(profile.rest_time_unsupervised_cents)} / {eur(profile.rest_time_supervised_cents)}</strong>
            <span>pro Stunde · unbeaufsichtigt / beaufsichtigt</span>
          </div>
        )}
      </div>
      <p className="bk-hint">
        {profile.deposit_mode === "none"
          ? "Keine Anzahlung nötig, bezahlt wird vor Ort."
          : profile.deposit_mode === "fixed"
            ? `Nach der Bestätigung wird eine Anzahlung von ${eur(profile.deposit_value)} fällig, der Rest vor Ort.`
            : profile.deposit_mode === "percent"
              ? `Nach der Bestätigung wird eine Anzahlung von ${profile.deposit_value} % fällig, der Rest vor Ort.`
              : "Nach der Bestätigung wird eine Anzahlung fällig, der Rest wird vor Ort bezahlt."}
      </p>
    </section>
  );
}

/** Zusatz-Pakete wie bei Lady Vanillaice: Vorbereitung bis zur Session und Langzeiterziehung. */
function ExtraPackages({ extras, ownerId, loggedIn, slug }: { extras: CreatorExtras; ownerId: string; loggedIn: boolean; slug: string }) {
  const contact = loggedIn ? `/kammer?contact=${ownerId}` : `/anmelden?next=/buchen/${slug}`;
  return (
    <>
      {extras.prep_enabled && (
        <section className="bk-card" style={{ maxWidth: 1440, margin: "18px auto 0" }}>
          <span className="bk-eyebrow">VORBEREITUNG BIS ZUR SESSION</span>
          <p className="bk-hint">Bis zu deinem Termin bekommst du Bilder und Sprachnachrichten zur Einstimmung. Buchbar ab {PREP_MIN_DAYS} Tagen vor dem Termin, direkt bei der Anfrage oder später unter „Meine Buchungen“. Der Preis richtet sich nach den Tagen bis zur Session (mindestens eine Woche).</p>
          <div className="bk-pkg-grid">
            {PREP_PACKAGES.filter((p) => Number(extras.prep_prices[p.key] ?? 0) > 0).map((p) => (
              <div key={p.key} className="bk-pkg">
                <span>{p.key}</span>
                <strong>{eur(Number(extras.prep_prices[p.key]))}</strong>
                <span className="bk-hint" style={{ margin: 0 }}>pro Woche · {prepMessagesLabel(p.perWeek)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {extras.longterm_enabled && (
        <section className="bk-card" style={{ maxWidth: 1440, margin: "18px auto 0" }}>
          <span className="bk-eyebrow">LANGZEITERZIEHUNG</span>
          <p className="bk-hint">Erziehung über Wochen und Monate. Bezahlt wird im Voraus, vor dem Start besprechen wir Tabus, Grenzen und Safeword.</p>
          <div className="bk-pkg-grid">
            {LONGTERM_PACKAGES.filter((p) => Number(extras.longterm_prices[p.key] ?? 0) > 0).map((p) => (
              <div key={p.key} className={`bk-pkg ${p.key === "Premium" ? "hl" : ""}`}>
                <span>{p.key}</span>
                <strong>{eur(Number(extras.longterm_prices[p.key]))}</strong>
                <span className="bk-hint" style={{ margin: 0 }}>pro Monat</span>
                <ul>{p.items.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ))}
          </div>
          {extras.longterm_note && <p className="bk-hint" style={{ whiteSpace: "pre-wrap" }}>{extras.longterm_note}</p>}
          <Link href={contact} className="bk-primary" style={{ display: "inline-block", marginTop: 12, textDecoration: "none" }}>{loggedIn ? "Langzeiterziehung anfragen" : "Anmelden und anfragen"}</Link>
        </section>
      )}
    </>
  );
}
