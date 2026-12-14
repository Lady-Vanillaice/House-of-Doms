"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import "./legal.css";

const KEY = "hod-privacy-notice-v1";

/** Hinweis statt Einwilligung: es werden nur technisch notwendige Speicherungen genutzt (§ 25 Abs. 2 TDDDG). */
export default function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      setVisible(!window.localStorage.getItem(KEY));
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const close = () => {
    try {
      window.localStorage.setItem(KEY, new Date().toISOString());
    } catch {
      // Hinweis lässt sich trotzdem schließen.
    }
    setVisible(false);
  };

  return (
    <aside className="cookieNote" aria-label="Datenschutzhinweis">
      <p>
        Wir speichern nur, was für Anmeldung, Sicherheit und deine Einstellungen nötig ist. Keine Werbe- oder
        Analyse-Tracker. <Link href="/datenschutz">Datenschutzerklärung</Link>
      </p>
      <button type="button" className="legalBtn primary" onClick={close}>Verstanden</button>
    </aside>
  );
}
