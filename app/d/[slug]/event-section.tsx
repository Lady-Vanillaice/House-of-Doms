"use client";
import { useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";

type F = { id: string; image_url: string; caption: string; event_name: string };
/** Freigegebene Eventfotos eines Members auf seiner Homepage. */
export default function EventSection({ slug }: { slug: string }) {
  const [rows, setRows] = useState<F[]>([]);
  useEffect(() => { void createClient().rpc("get_event_photos", { p_slug: slug, p_limit: 12 }).then(({ data }) => setRows((data || []) as F[])); }, [slug]);
  if (!rows.length) return null;
  return <section id="events" className="publicSection"><span>EVENTS</span><h3>Auftritte & Events</h3>
    <div className="eventStrip">{rows.map((f) => <figure key={f.id}><img src={f.image_url} alt={f.caption || f.event_name || "Eventfoto"} loading="lazy" />{(f.event_name || f.caption) && <figcaption>{[f.event_name, f.caption].filter(Boolean).join(" · ")}</figcaption>}</figure>)}</div>
  </section>;
}
