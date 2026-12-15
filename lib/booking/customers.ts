/** Gleicher Kunden-Schlüssel wie public.booking_customer_key in der Datenbank (Konto vor E-Mail vor Name). */
export function customerKeyOf(requesterId: string | null, email?: string | null, name?: string | null) {
  if (requesterId) return `u:${requesterId}`;
  if (email?.trim()) return `e:${email.trim().toLowerCase()}`;
  return `n:${(name?.trim() || "Gast").toLowerCase()}`;
}
