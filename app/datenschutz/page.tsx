import type { Metadata } from "next";
import { Email, LegalShell, Missing } from "../legal-ui";
import { operator } from "../../lib/legal/operator";

export const metadata: Metadata = {
  title: "Datenschutz · House of Doms",
  description: "Datenschutzerklärung von House of Doms.",
};

export default function DatenschutzPage() {
  const o = operator;
  return (
    <LegalShell current="/datenschutz" kicker="DATENSCHUTZ" title="Datenschutzerklärung">
      <p>
        Diskretion ist bei House of Doms Grundlage, nicht Zusatz. Hier erfährst du, welche Daten wir verarbeiten,
        warum, wie lange und welche Rechte du hast.
      </p>

      <h2>1. Verantwortliche Stelle</h2>
      <p>
        <strong>{o.ownerLine}</strong>
        <br />
        {o.addressLines.map((line) => (<span key={line}>{line}<br /></span>))}
        E-Mail: <Email address={o.email} />
      </p>

      <h2>2. Grundsätze</h2>
      <p>
        Wir verarbeiten personenbezogene Daten nach der Datenschutz-Grundverordnung (DSGVO), dem
        Bundesdatenschutzgesetz (BDSG) und dem Telekommunikation-Digitale-Dienste-Datenschutz-Gesetz (TDDDG).
        Wir verkaufen keine Daten und nutzen keine Werbe- oder Analyse-Tracker.
      </p>

      <h2>3. Welche Daten wir verarbeiten</h2>
      <h3>Besuch der Website</h3>
      <p>
        Beim Aufruf speichert unser Hosting-Anbieter technisch notwendige Daten (IP-Adresse, Zeitpunkt, aufgerufene
        Seite, Browser-Informationen) in Server-Logfiles. Rechtsgrundlage ist unser berechtigtes Interesse an einem
        sicheren Betrieb (Art. 6 Abs. 1 lit. f DSGVO).
      </p>
      <h3>Benutzerkonto</h3>
      <p>
        Für ein Konto verarbeiten wir E-Mail-Adresse, Passwort (nur verschlüsselt gespeichert), Pseudonym bzw.
        Anzeigename, Rolle (z. B. Domina, Sub, Studio) und Profilangaben, die du selbst einträgst. Rechtsgrundlage
        ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO).
      </p>
      <h3>Besonders sensible Angaben</h3>
      <p>
        Angaben zu Vorlieben, Tabus, Grenzen, Safewords, Gesundheitshinweisen, Keuschhaltung, Aufgaben,
        Sessions und private Nachrichten können Rückschlüsse auf dein Sexualleben zulassen und gehören damit zu
        den besonderen Kategorien nach Art. 9 DSGVO. Wir verarbeiten sie nur, weil und soweit du sie freiwillig
        einträgst und ausdrücklich eingewilligt hast (Art. 9 Abs. 2 lit. a DSGVO). Sie sind nur für dich und die
        Personen sichtbar, mit denen du sie teilst. Du kannst die Einwilligung jederzeit widerrufen, indem du die
        Angaben löschst oder uns schreibst.
      </p>
      <h3>Buchungen, Käufe und Kassenbuch</h3>
      <p>
        Für Studio-Termine, Käufe und Abonnements verarbeiten wir Termin-, Bestell- und Zahlungsdaten
        (Art. 6 Abs. 1 lit. b DSGVO) sowie die steuerlich vorgeschriebenen Buchungsbelege (Art. 6 Abs. 1 lit. c DSGVO).
        Zahlungen wickelt ein externer Zahlungsanbieter ab:{" "}
        {o.paymentProvider ?? <Missing>Zahlungsanbieter, sobald entschieden</Missing>}. Vollständige Kartendaten
        speichern wir nicht.
      </p>
      <h3>Altersprüfung</h3>
      <p>
        Weil House of Doms Inhalte für Erwachsene enthält, sind wir gesetzlich verpflichtet, die Volljährigkeit zu
        prüfen (Jugendmedienschutz-Staatsvertrag, Art. 6 Abs. 1 lit. c DSGVO). Die Prüfung übernimmt ein
        spezialisierter Anbieter:{" "}
        {o.ageVerificationProvider ?? <Missing>Altersprüfungs-Anbieter, sobald entschieden</Missing>}. Wir erhalten
        davon nur das Ergebnis (volljährig ja/nein) und keine Ausweiskopie. Bei der Prüfung wird ein Selfie per KI
        ausgewertet; wer jünger als 23 wirkt, bestätigt das Alter zusätzlich mit der Online-Ausweisfunktion. Die
        Übermittlung in die USA erfolgt auf Grundlage des EU-US Data Privacy Framework bzw. von EU-Standardvertragsklauseln.
      </p>
      <h3>KI-Schreibhilfe</h3>
      <p>
        Wenn du die optionale KI-Schreibhilfe für Nachrichten oder Aufgaben nutzt, werden die dafür nötigen Texte an
        OpenAI (OpenAI Ireland Ltd. bzw. OpenAI, L.L.C., USA) übertragen, um einen Vorschlag zu erstellen. Das
        geschieht nur, wenn du die Funktion aktiv aufrufst (Art. 6 Abs. 1 lit. a DSGVO). OpenAI nutzt über die
        Programmierschnittstelle übermittelte Daten nach eigenen Angaben nicht zum Training seiner Modelle.
      </p>

      <h2>4. Dienstleister (Auftragsverarbeiter)</h2>
      <ul>
        <li>
          <strong>Vercel Inc.</strong> (USA): Hosting der Website. Die Übermittlung in die USA erfolgt auf Grundlage
          des EU-US Data Privacy Framework bzw. von EU-Standardvertragsklauseln.
        </li>
        <li>
          <strong>Supabase Inc.</strong>: Datenbank, Anmeldung und Speicherung von Medien. Speicherort:{" "}
          {o.supabaseRegion ?? <Missing>Region des Supabase-Projekts</Missing>}.
        </li>
        <li><strong>Persona Identities, Inc.</strong> (USA): Altersverifikation (siehe oben).</li>
        <li><strong>OpenAI</strong>: nur bei aktiver Nutzung der KI-Schreibhilfe (siehe oben).</li>
        <li><strong>Google Fonts</strong>: Schriftarten werden aktuell von Servern der Google Ireland Ltd. geladen; dabei wird deine IP-Adresse an Google übertragen.</li>
      </ul>
      <p>Mit allen Dienstleistern bestehen bzw. werden Verträge zur Auftragsverarbeitung nach Art. 28 DSGVO geschlossen.</p>

      <h2>5. Creator auf der Plattform</h2>
      <p>
        Wenn du über House of Doms Kontakt zu einer Domina, einem Dom oder einem Studio aufnimmst, eine Session
        buchst oder etwas kaufst, sieht diese Person die Angaben, die für die Anfrage nötig sind. Für die eigene
        Weiterverarbeitung (z. B. ihre Kundenkartei) ist sie selbst datenschutzrechtlich verantwortlich.
      </p>
      <p>
        Homepage-Chat: Schreibst du einem Member of the House über den Chat auf seiner Homepage, speichern wir deinen Namen,
        freiwillig deine E-Mail-Adresse und die Nachrichten. Sie sieht nur das Member of the House. Mit E-Mail-Adresse bekommst du
        einen Hinweis, wenn sie antwortet. Der Chat-Code wird in deinem Browser gespeichert, damit du zurückkommen kannst.
        Chats werden 3 Monate nach der letzten Nachricht automatisch gelöscht.
      </p>
      <p>
        Push-Nachrichten: Wenn du sie einschaltest, speichern wir die Push-Adresse deines Geräts, um dir Mitteilungen
        zu schicken. Die Zustellung läuft über den Push-Dienst deines Browsers bzw. Handys (z. B. Apple, Google, Mozilla).
        Du kannst Push jederzeit in den Einstellungen ausschalten; die Geräteadresse wird dann gelöscht.
      </p>

      <h2>6. Speicherung im Browser</h2>
      <p>
        Wir speichern im Browser nur, was für die Funktion nötig ist: Anmeldung, Sprachwahl, Rolle, Favoriten,
        deine Bestätigung der Altersabfrage und dieses Hinweises (§ 25 Abs. 2 TDDDG). Es gibt keine Werbe- oder
        Tracking-Cookies.
      </p>

      <h2>7. Speicherdauer</h2>
      <ul>
        <li>Kontodaten: bis zur Löschung deines Kontos.</li>
        <li>Anfragen ohne Termin: spätestens 3 Monate nach der letzten Nachricht.</li>
        <li>Termin- und Session-Angaben: spätestens 6 Monate nach dem Termin, soweit keine Aufbewahrungspflicht besteht.</li>
        <li>Rechnungs- und Buchungsbelege: gesetzliche Aufbewahrung von bis zu 10 Jahren (§ 147 AO, § 257 HGB).</li>
        <li>Server-Logfiles: höchstens 30 Tage.</li>
      </ul>

      <h2>8. Deine Rechte</h2>
      <p>Du hast jederzeit und kostenlos das Recht auf:</p>
      <ul>
        <li>Auskunft über deine gespeicherten Daten (Art. 15 DSGVO)</li>
        <li>Berichtigung (Art. 16 DSGVO) und Löschung (Art. 17 DSGVO)</li>
        <li>Einschränkung der Verarbeitung (Art. 18 DSGVO)</li>
        <li>Datenübertragbarkeit (Art. 20 DSGVO)</li>
        <li>Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21 DSGVO)</li>
        <li>Widerruf erteilter Einwilligungen mit Wirkung für die Zukunft (Art. 7 Abs. 3 DSGVO)</li>
      </ul>
      <p>Eine formlose E-Mail an <Email address={o.email} /> genügt.</p>
      <p>
        Du kannst dich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren, zum Beispiel bei der für uns
        zuständigen Behörde:{" "}
        {o.dataProtectionAuthority ? (
          <a href={o.dataProtectionAuthority.url} target="_blank" rel="noopener noreferrer">{o.dataProtectionAuthority.name}</a>
        ) : (
          <Missing>zuständige Aufsichtsbehörde (richtet sich nach dem Geschäftssitz)</Missing>
        )}
        .
      </p>

      <h2>9. Datensicherheit</h2>
      <p>
        Alle Verbindungen sind TLS-verschlüsselt. Private Inhalte und Medien liegen in geschützten Bereichen mit
        Zugriffsbeschränkung pro Person (Row Level Security).
      </p>

      <h2>10. Änderungen</h2>
      <p>Wir passen diese Erklärung an, wenn sich die Plattform oder die Rechtslage ändert. Es gilt die hier veröffentlichte Fassung.</p>
    </LegalShell>
  );
}
