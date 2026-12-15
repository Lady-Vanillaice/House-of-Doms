"use client";
import { useEffect } from "react";
import { createClient } from "../../lib/supabase/client";

const KEY = "hod-ref";

/** „Dominas werben Dominas“: merkt sich ?ref=CODE und ordnet das Konto nach der Anmeldung zu. */
export default function RefCapture() {
  useEffect(() => {
    try {
      const ref = new URLSearchParams(window.location.search).get("ref");
      if (ref && /^[a-z0-9]{6,12}$/i.test(ref)) localStorage.setItem(KEY, JSON.stringify({ code: ref.toLowerCase(), at: Date.now() }));
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const { code, at } = JSON.parse(raw) as { code: string; at: number };
      if (Date.now() - at > 30 * 864e5) { localStorage.removeItem(KEY); return; }
      const s = createClient();
      s.auth.getUser().then(async ({ data }) => {
        if (!data.user) return;
        await s.rpc("claim_referral", { p_code: code });
        localStorage.removeItem(KEY);
      }).catch(() => {});
    } catch { /* egal */ }
  }, []);
  return null;
}
