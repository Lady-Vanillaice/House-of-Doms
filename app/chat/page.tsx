"use client";

import Link from "next/link";
import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "../../lib/supabase/client";
import "./chat.css";

type ChatRow = { id: string; visitor_name: string; has_email: boolean; created_at: string; updated_at: string; unread: number; last_text: string | null; last_from: string | null };
type Msg = { id: string; sender: "visitor" | "creator"; body: string; created_at: string };
type Detail = { id: string; visitor_name: string; visitor_email: string | null; created_at: string };

const time = (iso: string) => new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(iso));

function ChatInbox() {
  const params = useSearchParams();
  const [chats, setChats] = useState<ChatRow[]>([]);
  const [active, setActive] = useState<string | null>(params.get("c"));
  const [detail, setDetail] = useState<Detail | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [site, setSite] = useState<{ slug: string; chat_enabled: boolean; is_published: boolean } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(async () => {
    const s = createClient();
    const { data: u } = await s.auth.getUser();
    if (!u.user) { location.href = "/anmelden?next=/chat"; return; }
    const [{ data }, { data: st }] = await Promise.all([
      s.rpc("get_my_site_chats"),
      s.from("domina_sites").select("slug,chat_enabled,is_published").eq("owner_id", u.user.id).maybeSingle(),
    ]);
    setChats((data || []) as ChatRow[]);
    setSite((st as typeof site) ?? null);
  }, []);

  const loadChat = useCallback(async (id: string) => {
    const s = createClient();
    const [{ data: d }, { data: m }] = await Promise.all([
      s.from("site_chats").select("id,visitor_name,visitor_email,created_at").eq("id", id).maybeSingle(),
      s.from("site_chat_messages").select("id,sender,body,created_at").eq("chat_id", id).order("created_at"),
    ]);
    setDetail((d as Detail) ?? null);
    setMsgs((m || []) as Msg[]);
    await s.rpc("mark_site_chat_read", { p_chat_id: id });
  }, []);

  useEffect(() => { void loadList(); const t = setInterval(() => void loadList(), 15_000); return () => clearInterval(t); }, [loadList]);
  useEffect(() => {
    if (!active) { setDetail(null); setMsgs([]); return; }
    void loadChat(active);
    const t = setInterval(() => void loadChat(active), 10_000);
    return () => clearInterval(t);
  }, [active, loadChat]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [msgs.length]);

  async function reply(e: FormEvent) {
    e.preventDefault();
    if (!active || !text.trim()) return;
    setBusy(true); setNote("");
    const { data, error } = await createClient().rpc("reply_site_chat", { p_chat_id: active, p_text: text.trim() });
    setBusy(false);
    if (error) { setNote(error.message); return; }
    setText("");
    setNote(data ? "Gesendet. Der Gast bekommt einen E-Mail-Hinweis." : "Gesendet. Der Gast sieht die Antwort, sobald er den Chat öffnet.");
    await Promise.all([loadChat(active), loadList()]);
  }

  async function remove() {
    if (!active || !detail) return;
    if (!window.confirm(`Chat mit ${detail.visitor_name} endgültig löschen?`)) return;
    await createClient().from("site_chats").delete().eq("id", active);
    setActive(null); await loadList();
  }

  async function toggle() {
    if (!site) return;
    const { error } = await createClient().rpc("set_my_site_chat_enabled", { p_enabled: !site.chat_enabled });
    if (error) { setNote(error.message); return; }
    setSite({ ...site, chat_enabled: !site.chat_enabled });
  }

  return <main className="chatInbox">
    <header>
      <Link href="/dashboard">← Dashboard</Link>
      <span>HOMEPAGE-CHAT</span>
      <h1>Chat</h1>
      <p>Besucher deiner Homepage schreiben dir hier, ohne Konto. Bei neuen Nachrichten bekommst du eine Mitteilung und, wenn eingeschaltet, einen Push aufs Handy.</p>
      {site === null && <p className="chatWarn">Du hast noch keine Homepage. <Link href="/homepage-builder">Homepage anlegen</Link>, dann erscheint dort der Chat-Knopf.</p>}
      {site && <div className="chatSiteBar">
        <span>Chat auf deiner Homepage: <b>{site.chat_enabled ? "AN" : "AUS"}</b>{!site.is_published && " (Homepage ist noch nicht veröffentlicht)"}</span>
        <button type="button" onClick={() => void toggle()}>{site.chat_enabled ? "Chat ausschalten" : "Chat einschalten"}</button>
        {site.is_published && <a href={`/d/${site.slug}`} target="_blank">Homepage ansehen ↗</a>}
      </div>}
    </header>
    <section className={`chatLayout ${active ? "hasActive" : ""}`}>
      <aside className="chatList">
        {chats.length === 0 && <p className="chatEmpty">Noch keine Chats.</p>}
        {chats.map(c => <button type="button" key={c.id} className={`chatItem ${c.id === active ? "on" : ""}`} onClick={() => setActive(c.id)}>
          <div><strong>{c.visitor_name}</strong><small>{time(c.updated_at)}</small></div>
          <p>{c.last_from === "creator" ? "Du: " : ""}{c.last_text}</p>
          {c.unread > 0 && <i>{c.unread}</i>}
        </button>)}
      </aside>
      <div className="chatPane">
        {!detail && <p className="chatEmpty">Wähle links einen Chat aus.</p>}
        {detail && <>
          <div className="chatPaneHead">
            <button type="button" className="chatBack" onClick={() => setActive(null)}>←</button>
            <div><strong>{detail.visitor_name}</strong><small>{detail.visitor_email ? detail.visitor_email : "keine E-Mail angegeben"} · seit {time(detail.created_at)}</small></div>
            <button type="button" className="chatDelete" onClick={() => void remove()}>Löschen</button>
          </div>
          <div className="chatMsgs" ref={listRef}>{msgs.map(m => <div key={m.id} className={`chatMsg ${m.sender}`}><p>{m.body}</p><small>{time(m.created_at)}</small></div>)}</div>
          <form onSubmit={reply}><textarea rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="Antwort schreiben …" maxLength={4000} /><button disabled={busy || !text.trim()}>{busy ? "Sendet …" : "Antworten"}</button></form>
          {note && <p className="chatNote">{note}</p>}
        </>}
      </div>
    </section>
  </main>;
}

export default function ChatPage() {
  return <Suspense fallback={<main className="chatInbox"><p>Lädt …</p></main>}><ChatInbox /></Suspense>;
}
