"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import "./legal.css";

const KEY = "hod-age-confirmed";
/** Rechtsseiten müssen ohne Hürde erreichbar sein. */
const FREE_PATHS = ["/impressum", "/datenschutz", "/agb"];

/**
 * Altersabfrage beim Betreten der Seite, 1:1 wie bei lady-vanillaice (einmal pro Browser).
 * Ersetzt KEINE Altersverifikation nach JMStV. Die echte Prüfung kommt über einen
 * von der KJM anerkannten Anbieter, sobald er ausgewählt ist.
 */
export default function AgeGate() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      setShow(!window.localStorage.getItem(KEY));
    } catch {
      setShow(true);
    }
  }, []);

  const blocking = show && !FREE_PATHS.some((p) => pathname?.startsWith(p));

  // Fokus in den Dialog setzen und dort halten, solange er offen ist.
  useEffect(() => {
    if (!blocking) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button, a[href]"));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !dialogRef.current.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [blocking]);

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
    <div ref={dialogRef} className="ageGate" role="dialog" aria-modal="true" aria-labelledby="age-gate-title">
      <div className="ageGateBox">
        <span className="legalKicker">HINWEIS · 18+</span>
        <h2 id="age-gate-title">Willkommen</h2>
        <p>
          Diese Website richtet sich ausschließlich an volljährige Personen. Mit dem Betreten bestätigen Sie, dass
          Sie das 18. Lebensjahr vollendet haben und die Inhalte freiwillig ansehen möchten.
        </p>
        <div className="ageGateActions">
          <button ref={confirmRef} type="button" className="legalBtn primary" onClick={confirm}>Ich bin 18+ · Eintreten</button>
          <a className="legalBtn" href="https://www.google.com">Verlassen</a>
        </div>
        <p style={{ marginTop: 18, fontSize: ".8rem" }}>
          <Link href="/impressum">Impressum</Link> · <Link href="/datenschutz">Datenschutz</Link>
        </p>
      </div>
    </div>
  );
}
