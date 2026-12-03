import type { Metadata } from "next";
import { LegalShell, Missing } from "../legal-ui";
import { operator } from "../../lib/legal/operator";

export const metadata: Metadata = {
  title: "AGB · House of Doms",
  description: "Allgemeine Geschäftsbedingungen von House of Doms.",
};

export default function AgbPage() {
  const o = operator;
  return (
    <LegalShell current="/agb" kicker="AGB" title="Allgemeine Geschäftsbedingungen">
      <p className="legalDraft">
        Entwurf: Diese AGB sind eine Vorlage und sollten vor dem Start mit zahlenden Kund:innen anwaltlich geprüft
        werden.
      </p>

      <h2>§ 1 Geltungsbereich und Anbieterin</h2>
      <p>
        Diese AGB gelten für die Nutzung der Plattform House of Doms. Anbieterin ist {o.ownerLine}, Anschrift
        siehe <a href="/impressum">Impressum</a>.
      </p>

      <h2>§ 2 Rolle der Plattform</h2>
      <p>
        House of Doms stellt volljährigen Creator (Dominas, Doms, Studios) und Mitgliedern technische Funktionen
        bereit: Profile, Online-Verkauf, Abonnements, Langzeiterziehung, Keuschhaltung, Aufgaben, Nachrichten,
        Kalender und Studio-Buchung. Verträge über Sessions, Erziehung und Inhalte kommen direkt zwischen Mitglied
        und Creator zustande, sofern beim Angebot nichts anderes angegeben ist. House of Doms ist dabei nur Vermittlerin.
      </p>

      <h2>§ 3 Volljährigkeit</h2>
      <p>
        Die Nutzung ist nur Personen ab 18 Jahren erlaubt. Für nicht frei zugängliche Bereiche ist eine Altersprüfung
        über einen anerkannten Anbieter Pflicht. Falsche Angaben führen zur sofortigen Sperrung.
      </p>

      <h2>§ 4 Konto</h2>
      <p>
        Jede Person darf nur ein Konto pro Rolle führen. Zugangsdaten sind geheim zu halten. Wir dürfen Konten bei
        Verstößen gegen diese AGB sperren oder löschen.
      </p>

      <h2>§ 5 Einvernehmlichkeit und verbotene Inhalte</h2>
      <p>Alle Interaktionen beruhen auf freiwilliger, informierter und jederzeit widerrufbarer Zustimmung. Verboten sind insbesondere:</p>
      <ul>
        <li>Inhalte mit oder für Minderjährige,</li>
        <li>Erpressung, Drohungen, Zwang und das Übergehen vereinbarter Grenzen oder Safewords,</li>
        <li>die Veröffentlichung privater Inhalte ohne Zustimmung der gezeigten Person,</li>
        <li>Inhalte, an denen du keine Rechte hast,</li>
        <li>Finanzforderungen über vereinbarte Budgets hinaus sowie Kredit- oder Schuldenzwang.</li>
      </ul>
      <p>Jede beteiligte Person kann eine Langzeiterziehung, Keuschhaltung oder Session jederzeit beenden.</p>

      <h2>§ 6 Pflichten der Creator</h2>
      <p>
        Creator sind für ihre Angebote, Preise, Inhalte, Steuern und ihre eigene Anbieterkennzeichnung verantwortlich.
        Sie bestätigen, dass alle gezeigten Personen volljährig sind und der Veröffentlichung zugestimmt haben.
      </p>

      <h2>§ 7 Preise und Zahlung</h2>
      <p>
        Es gelten die beim Angebot angezeigten Preise. Die Zahlung erfolgt über{" "}
        {o.paymentProvider ?? <Missing>Zahlungsanbieter</Missing>}. Die Gebühren der Plattform für Creator stehen im{" "}
        <a href="/gebuehrenmodell">Gebührenmodell</a>.
      </p>

      <h2>§ 8 Digitale Inhalte und Widerrufsrecht</h2>
      <p>
        Verbraucher:innen haben grundsätzlich ein 14-tägiges Widerrufsrecht. Bei digitalen Inhalten (z. B. Videos,
        Fotos, Downloads) erlischt es, wenn du ausdrücklich zustimmst, dass die Bereitstellung vor Ablauf der
        Widerrufsfrist beginnt, und bestätigst, dass du dadurch dein Widerrufsrecht verlierst (§ 356 Abs. 5 BGB).
      </p>
      <p><Missing>vollständige Widerrufsbelehrung mit Muster-Widerrufsformular</Missing></p>

      <h2>§ 9 Studio-Termine</h2>
      <p>
        Termine werden mit der jeweiligen Domina bzw. dem Studio vereinbart. Anzahlung, Stornofristen und
        Ausfallgebühren legt der Creator beim Angebot fest und sie werden vor der Buchung angezeigt.
      </p>
      <p><Missing>Standard-Stornoregeln der Plattform, falls ein Creator keine eigenen angibt</Missing></p>

      <h2>§ 10 Abonnements</h2>
      <p>
        Abonnements laufen für den angezeigten Zeitraum und verlängern sich, bis sie gekündigt werden. Nach der
        Mindestlaufzeit kannst du jederzeit zum Ende des laufenden Zeitraums über die Kontoeinstellungen kündigen.
      </p>

      <h2>§ 11 Haftung</h2>
      <p>
        Wir haften unbeschränkt bei Vorsatz, grober Fahrlässigkeit und bei Verletzung von Leben, Körper oder
        Gesundheit. Bei leichter Fahrlässigkeit haften wir nur für die Verletzung wesentlicher Vertragspflichten und
        begrenzt auf den vorhersehbaren, vertragstypischen Schaden. Für Inhalte und Leistungen der Creator haften
        diese selbst.
      </p>

      <h2>§ 12 Schlussbestimmungen</h2>
      <p>
        Es gilt deutsches Recht. Gegenüber Verbraucher:innen gilt dies nur, soweit dadurch nicht zwingende
        Schutzvorschriften des Staates entzogen werden, in dem sie wohnen. Sollte eine Bestimmung unwirksam sein,
        bleiben die übrigen wirksam.
      </p>
    </LegalShell>
  );
}
