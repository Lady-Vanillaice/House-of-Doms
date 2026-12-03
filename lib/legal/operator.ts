/**
 * Zentrale Betreiberangaben für Impressum, Datenschutz und AGB.
 *
 * Alles, was hier `null` ist, wird auf den Rechtsseiten als deutlich sichtbarer
 * Platzhalter „noch offen“ angezeigt. Sobald die Angabe vorliegt, nur hier eintragen.
 */
export const LEGAL_LAST_UPDATED = "03.12.2026";

export const operator = {
  platformName: "House of Doms",
  /** Wie bei lady-vanillaice: Herzblutmadls – Selina Gorgosch (Einzelunternehmen). */
  ownerLine: "House of Doms gehört zu Herzblutmadls – Selina Gorgosch",
  responsiblePerson: "Selina Gorgosch",
  addressLines: ["c/o Online-Impressum #5814", "Europaring 90", "53757 St. Augustin", "Deutschland"],
  /** Eigene Adresse bei IONOS (z. B. kontakt@…), wird von der Nutzerin noch angelegt. */
  email: null as string | null,
  telegram: { handle: "@ladyvanillaice", url: "https://t.me/ladyvanillaice" },
  /** Pflicht nach § 5 DDG: ein zweiter schneller Kontaktweg (Telefon oder Kontaktformular). */
  phone: null as string | null,
  /** Nur nötig, falls vorhanden (§ 27a UStG). */
  vatId: null as string | null,
  /** Pflicht für Anbieter entwicklungsbeeinträchtigender Inhalte (§ 7 JMStV). */
  youthProtectionOfficer: null as { name: string; email: string } | null,
  /** Zuständige Datenschutz-Aufsichtsbehörde richtet sich nach dem tatsächlichen Wohn-/Geschäftssitz. */
  dataProtectionAuthority: null as { name: string; url: string } | null,
  /** Speicherregion des Supabase-Projekts (z. B. „EU – Frankfurt“). */
  supabaseRegion: null as string | null,
  /** Zahlungsanbieter, sobald entschieden. */
  paymentProvider: null as string | null,
  /** Anbieter der Altersprüfung, sobald entschieden. */
  ageVerificationProvider: "Persona Identities, Inc. (USA), ein von der KJM positiv bewertetes Verfahren" as string | null,
};
