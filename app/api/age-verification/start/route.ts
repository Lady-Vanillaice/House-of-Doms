import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase/server";
import { personaConfig, personaHostedFlowUrl } from "../../../../lib/age-verification/persona";

/** Startet die Persona-Prüfung für die angemeldete Person und leitet zu Persona weiter. */
export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const config = personaConfig();
  if (!config) return NextResponse.redirect(`${origin}/altersverifikation?fehler=nicht-eingerichtet`);

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.redirect(`${origin}/anmelden`);

  return NextResponse.redirect(
    personaHostedFlowUrl({ ...config, userId: data.user.id, redirectUri: `${origin}/altersverifikation?zurueck=1` }),
  );
}
