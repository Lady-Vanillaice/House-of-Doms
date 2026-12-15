import Link from "next/link";
import "./legal.css";

export default function LegalFooter() {
  return (
    <footer className="legalFooter" aria-label="Rechtliches">
      <span>© House of Doms · 18+</span>
      <Link href="/frage">Frage an uns</Link>
      <Link href="/eventfotos">Eventfotos</Link>
      <Link href="/partner-shops">Partner-Shops</Link>
      <Link href="/impressum">Impressum</Link>
      <Link href="/datenschutz">Datenschutz</Link>
      <Link href="/agb">AGB</Link>
      <Link href="/safety">Sicherheit</Link>
      <Link href="/melden">Inhalt melden</Link>
    </footer>
  );
}
