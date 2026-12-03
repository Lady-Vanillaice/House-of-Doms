import Link from "next/link";
import "./legal.css";
import { LEGAL_LAST_UPDATED } from "../lib/legal/operator";

const pages = [
  { href: "/impressum", label: "Impressum" },
  { href: "/datenschutz", label: "Datenschutz" },
  { href: "/agb", label: "AGB" },
];

/** E-Mail-Link oder Platzhalter, solange die eigene Adresse fehlt. */
export function Email({ address }: { address: string | null }) {
  return address ? <a href={`mailto:${address}`}>{address}</a> : <Missing>eigene E-Mail-Adresse von House of Doms (IONOS)</Missing>;
}

/** Deutlich sichtbarer Platzhalter für Angaben, die noch fehlen. */
export function Missing({ children }: { children: React.ReactNode }) {
  return <span className="legalMissing">noch offen: {children}</span>;
}

export function LegalShell({ current, kicker, title, children }: { current: string; kicker: string; title: string; children: React.ReactNode }) {
  return (
    <main className="legalPage">
      <header className="legalNav">
        <Link href="/">HOUSE OF DOMS</Link>
        <nav aria-label="Rechtliches">
          {pages.map((p) => (
            <Link key={p.href} href={p.href} aria-current={p.href === current ? "page" : undefined}>{p.label}</Link>
          ))}
        </nav>
      </header>
      <article className="legalBody">
        <span className="legalKicker">{kicker}</span>
        <h1>{title}</h1>
        {children}
        <p className="legalUpdated">Stand: {LEGAL_LAST_UPDATED}</p>
      </article>
    </main>
  );
}
