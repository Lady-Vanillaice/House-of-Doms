"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import "./heute-frei.css";

/** Hinweis „Heute noch Members of the House frei“ – erscheint nur, wenn sich jemand frei gemeldet hat */
export function HeuteFreiBanner() {
  const [n, setN] = useState(0);
  useEffect(() => { createClient().rpc("get_free_doms_now").then(({ data }) => setN((data || []).length), () => {}); }, []);
  if (!n) return null;
  return (
    <Link className="hfBanner" href="/heute-frei">
      <span>🔥 <b>Heute frei:</b> {n === 1 ? "1 Member of the House hat" : `${n} Members of the House haben`} heute noch Zeit</span>
      <span>Ansehen →</span>
    </Link>
  );
}
