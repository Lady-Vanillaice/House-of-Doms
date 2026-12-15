import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Zahlung · House of Doms",
  robots: { index: false, follow: false },
};

// Rücksprung-Seite nach CCBill. In CCBill als Approval-URL /zahlung?status=ok
// und als Denial-URL /zahlung?status=abgelehnt eintragen.
export default async function ZahlungPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const ok = status === "ok";
  return (
    <main style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: "96px 20px", color: "#f4efe8", background: "#080808" }}>
      <section style={{ maxWidth: 560, textAlign: "center", border: "1px solid #3a2d1c", padding: "36px 28px", background: "#111" }}>
        <span style={{ letterSpacing: ".24em", fontSize: 11, color: "#c8a85e" }}>ZAHLUNG</span>
        <h1 style={{ fontSize: 34, margin: "12px 0" }}>{ok ? "Danke, deine Zahlung ist eingegangen." : "Die Zahlung wurde nicht abgeschlossen."}</h1>
        <p style={{ color: "#aaa", lineHeight: 1.7 }}>
          {ok
            ? "Die Freischaltung passiert automatisch, sobald CCBill die Zahlung bestätigt hat. Das dauert meist nur wenige Sekunden. Du bekommst eine Benachrichtigung."
            : "Es wurde nichts abgebucht. Du kannst es jederzeit erneut versuchen oder eine andere Karte verwenden."}
        </p>
        <p style={{ display: "flex", gap: 16, justifyContent: "center", flexWrap: "wrap", marginTop: 24 }}>
          <Link href="/benachrichtigungen" style={{ color: "#e2c173" }}>Benachrichtigungen</Link>
          <Link href="/kalender" style={{ color: "#e2c173" }}>Meine Buchungen</Link>
          <Link href="/abonnements" style={{ color: "#e2c173" }}>Abonnements</Link>
        </p>
        <p style={{ color: "#777", fontSize: 12, marginTop: 24 }}>Auf deiner Kartenabrechnung erscheint die Zahlung über CCBill.</p>
      </section>
    </main>
  );
}
