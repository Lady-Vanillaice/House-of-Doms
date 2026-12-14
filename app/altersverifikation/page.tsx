import type { Metadata } from "next";
import Link from "next/link";
import { LegalShell } from "../legal-ui";
import { createClient } from "../../lib/supabase/server";
import { personaConfig } from "../../lib/age-verification/persona";

export const metadata: Metadata = { title: "Altersverifikation · House of Doms", robots: { index: false } };
export const dynamic = "force-dynamic";

type Search = Promise<{ fehler?: string; zurueck?: string }>;

export default async function AltersverifikationPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const configured = Boolean(personaConfig());

  let loggedIn = false;
  let status: string | null = null;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    loggedIn = Boolean(data.user);
    if (data.user) {
      const { data: row } = await supabase.from("age_verifications").select("status").eq("user_id", data.user.id).maybeSingle();
      status = row?.status ?? null;
    }
  } catch {
    // Supabase nicht konfiguriert: Seite zeigt den Hinweis unten.
  }

  return (
    <LegalShell current="/altersverifikation" kicker="ALTERSVERIFIKATION" title="Volljährigkeit bestätigen">
      <p>
        Bereiche mit Inhalten für Erwachsene sind nach dem Jugendmedienschutz-Staatsvertrag nur für geprüft volljährige
        Personen zugänglich. Die Prüfung übernimmt unser Partner <strong>Persona</strong>, ein von der Kommission für
        Jugendmedienschutz (KJM) anerkanntes Verfahren.
      </p>
      <h2>So läuft es ab</h2>
      <ul>
        <li>Du machst ein kurzes Selfie. Eine KI schätzt daraus dein Alter, ohne dass du Ausweisdaten angeben musst.</li>
        <li>Wirkst du jünger als 23, bestätigst du dein Alter zusätzlich mit der Online-Ausweisfunktion.</li>
        <li>Wir erhalten nur das Ergebnis, keine Bilder und keine Ausweiskopie.</li>
      </ul>

      {status === "approved" ? (
        <p className="legalDraft" style={{ borderColor: "rgba(120,200,120,.6)", background: "rgba(120,200,120,.08)", color: "#cfe9cf" }}>
          Deine Volljährigkeit ist bestätigt. Danke!
        </p>
      ) : status === "declined" || status === "failed" ? (
        <p className="legalDraft">Die Prüfung war nicht erfolgreich. Du kannst es erneut versuchen.</p>
      ) : params.zurueck || status === "pending" ? (
        <p className="legalDraft">Danke! Das Ergebnis kommt in wenigen Augenblicken. Lade die Seite gleich neu.</p>
      ) : null}

      {!configured || params.fehler === "nicht-eingerichtet" ? (
        <p className="legalDraft">Die Altersverifikation wird gerade eingerichtet und ist bald verfügbar.</p>
      ) : !loggedIn ? (
        <p><Link className="legalBtn primary" href="/anmelden">Anmelden, um die Prüfung zu starten</Link></p>
      ) : status !== "approved" ? (
        <p><a className="legalBtn primary" href="/api/age-verification/start">Prüfung starten</a></p>
      ) : null}

      <p>Mehr dazu in der <Link href="/datenschutz">Datenschutzerklärung</Link>.</p>
    </LegalShell>
  );
}
