/** Getragene Wäsche: Auswahl für das Anfrageformular und Helfer (wie bei Lady Vanillaice). */
export const WORN_ITEM_OPTIONS = ["Höschen", "Socken", "Nylons / Strumpfhose", "String", "BH", "Latex", "Lack", "Leder", "Etwas anderes"] as const;

export const DEFAULT_WORN_ITEMS_TEXT =
  "Socken, Nylons, Höschen, Latex, Lack und Leder, von mir getragen und luftdicht eingeschweißt, damit mein Duft erhalten bleibt. Schreib mir deine Wünsche, ich schicke dir einen persönlichen Preisvorschlag.";

/** Preise immer auf volle 5 € runden. */
export function roundTo5(value: number) {
  return Math.max(0, Math.round(value / 5) * 5);
}

/** WhatsApp-Link mit vorausgefülltem Text (Nummer ins internationale Format). */
export function whatsappLink(phone: string, text: string) {
  let digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = "49" + digits.slice(1);
  digits = digits.replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function wornItemsOfferMessage(customer: string, price: number, text: string, domina: string) {
  return [`Hallo ${customer},`, "", "danke für deine Anfrage zu meiner getragenen Wäsche.", "", text.trim(), "", `Mein Preis für dich: ${price} €`, "", "Wenn du einverstanden bist, schick mir kurz eine Nachricht, dann bekommst du die Zahlungsinfos.", "", domina].join("\n");
}
