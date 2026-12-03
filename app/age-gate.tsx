"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import "./legal.css";

const KEY = "hod-age-confirmed";
/** Rechtsseiten müssen ohne Hürde erreichbar sein. */
const FREE_PATHS = ["/impressum", "/datenschutz", "/agb"];

/**
 * Vorläufige Altersabfrage (Selbstauskunft), übernommen von lady-vanillaice.
 * Ersetzt KEINE Altersverifikation nach JMStV. Die echte Prüfung kommt über einen
 * von der KJM anerkannten Anbieter, sobald er ausgewählt ist.
 */
export default function AgeGate() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      setShow(!window.localStorage.getItem(KEY));
    } catch {
      setShow(true);
    }
  }, []);

  if (!show || FREE_PATHS.some((p) => pathname?.startsWith(p))) return null;

  const confirm = () => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ confirmedAt: new Date().toISOString() }));
    } catch {
      // Ohne Speicher wird die Abfrage beim nächsten Besuch erneut gezeigt.
    }
    setShow(false);
  };

  return (
    <div className="ageGate" role="dialog" aria-modal="true" aria-labelledby="age-gate-title">
      <div className="ageGateBox">
        <span className="legalKicker">NUR FÜR ERWACHSENE</span>
        <h2 id="age-gate-title">Willkommen im House</h2>
        <p>
          House of Doms enthält Inhalte für Erwachsene rund um BDSM und Fetisch. Mit dem Betreten bestätigst du,
          dass du mindestens 18 Jahre alt bist und solche Inhalte sehen möchtest.
        </p>
        <div className="ageGateActions">
          <button type="button" className="legalBtn primary" onClick={confirm}>Ich bin 18 oder älter</button>
          <a className="legalBtn" href="https://www.google.com">Verlassen</a>
        </div>
        <p style={{ marginTop: 18, fontSize: ".8rem" }}>
          <Link href="/impressum">Impressum</Link> · <Link href="/datenschutz">Datenschutz</Link>
        </p>
      </div>
    </div>
  );
}
