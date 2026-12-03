import type { Metadata } from "next";
import { Email, LegalShell, Missing } from "../legal-ui";
import { operator } from "../../lib/legal/operator";

export const metadata: Metadata = {
  title: "Impressum · House of Doms",
  description: "Anbieterkennzeichnung von House of Doms.",
};

export default function ImpressumPage() {
  const o = operator;
  return (
    <LegalShell current="/impressum" kicker="IMPRESSUM" title="Anbieterkennzeichnung">
      <p>Angaben gemäß § 5 Digitale-Dienste-Gesetz (DDG).</p>

      <h2>Anbieterin</h2>
      <p>
        {o.ownerLine}
        <br />
        {o.addressLines.map((line) => (<span key={line}>{line}<br /></span>))}
      </p>

      <h2>Kontakt</h2>
      <p>
        E-Mail: <Email address={o.email} />
        <br />
        Telegram: <a href={o.telegram.url} target="_blank" rel="noopener noreferrer">{o.telegram.handle}</a>
        <br />
        Telefon: {o.phone ?? <Missing>Telefonnummer oder Kontaktformular als zweiter schneller Kontaktweg</Missing>}
      </p>

      {o.vatId && (
        <>
          <h2>Umsatzsteuer</h2>
          <p>Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: {o.vatId}</p>
        </>
      )}

      <h2>Verantwortlich für den Inhalt</h2>
      <p>Verantwortlich nach § 18 Abs. 2 Medienstaatsvertrag (MStV): {o.responsiblePerson}, Anschrift wie oben.</p>

      <h2>Jugendschutzbeauftragte/r</h2>
      <p>
        {o.youthProtectionOfficer ? (
          <>
            {o.youthProtectionOfficer.name}, E-Mail:{" "}
            <a href={`mailto:${o.youthProtectionOfficer.email}`}>{o.youthProtectionOfficer.email}</a>
          </>
        ) : (
          <Missing>Name und Kontakt der/des Jugendschutzbeauftragten (§ 7 JMStV)</Missing>
        )}
      </p>

      <h2>Inhalte der Creator</h2>
      <p>
        House of Doms ist eine Plattform, auf der volljährige Creator (Dominas, Doms und Studios) eigene Angebote
        veröffentlichen. Für Inhalte, Angebote und Termine einzelner Creator sind die jeweiligen Creator selbst
        verantwortlich. Hinweise auf rechtswidrige Inhalte kannst du jederzeit über <a href="/melden">Melden</a> oder
        per E-Mail an uns richten. Wir prüfen sie umgehend.
      </p>

      <h2>Verbraucherstreitbeilegung</h2>
      <p>
        Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer
        Verbraucherschlichtungsstelle teilzunehmen.
      </p>
    </LegalShell>
  );
}
