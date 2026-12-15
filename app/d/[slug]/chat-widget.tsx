"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { createClient } from "../../../lib/supabase/client";

type Msg = { id: string; from: "visitor" | "creator"; text: string; at: string };
type Chat = { token: string; name: string; has_email: boolean; messages: Msg[] };

const TOKEN_RE = /^[a-f0-9]{32}$/;
const time = (iso: string) => new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(iso));

/** Schwebender Chat-Knopf + Chat-Fenster für Besucher einer Domina-Homepage. */
export default function ChatWidget({ slug, name: dominaName }: { slug: string; name: string }) {
  const idKey = `hod-chat-${slug}`, seenKey = `hod-chat-seen-${slug}`;
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [chat, setChat] = useState<Chat | null>(null);
  const [seenAt, setSeenAt] = useState("");
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [text, setText] = useState(""), [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false), [error, setError] = useState(""), [copied, setCopied] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const fromUrl = url.searchParams.get("chat");
      if (fromUrl && TOKEN_RE.test(fromUrl)) {
        localStorage.setItem(idKey, fromUrl);
        url.searchParams.delete("chat");
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
        setToken(fromUrl); setOpen(true);
      } else {
        const stored = localStorage.getItem(idKey);
        if (stored && TOKEN_RE.test(stored)) setToken(stored);
      }
      setSeenAt(localStorage.getItem(seenKey) ?? "");
    } catch { /* ohne Speicher geht der Chat trotzdem für diesen Besuch */ }
  }, [idKey, seenKey]);

  // Laden und nach Antworten schauen (offen: alle 10 s, zu: jede Minute).
  useEffect(() => {
    if (!token) return;
    let stop = false;
    const load = async () => {
      const { data, error } = await createClient().rpc("get_site_chat", { p_slug: slug, p_token: token });
      if (stop || error) return;
      if (data) setChat(data as Chat);
      else { try { localStorage.removeItem(idKey); } catch { /* egal */ } setToken(null); setChat(null); }
    };
    void load();
    const t = window.setInterval(() => void load(), open ? 10_000 : 60_000);
    return () => { stop = true; window.clearInterval(t); };
  }, [token, open, slug, idKey]);

  const messages = chat?.messages ?? [];
  const lastReply = [...messages].reverse().find(m => m.from === "creator");
  const unread = !open && lastReply && lastReply.at > seenAt;

  useEffect(() => {
    if (!open) return;
    const latest = messages.length ? messages[messages.length - 1].at : "";
    if (latest && latest > seenAt) { setSeenAt(latest); try { localStorage.setItem(seenKey, latest); } catch { /* egal */ } }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [open, messages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    if (!token && name.trim().length < 2) { setError("Bitte gib deinen Namen an."); return; }
    setSending(true); setError("");
    const { data, error } = await createClient().rpc("send_site_chat_message", {
      p_slug: slug, p_token: token, p_name: token ? null : name.trim(), p_email: email.trim() || null, p_text: text.trim(), p_website: website || null,
    });
    setSending(false);
    if (error) { setError(error.message.length < 160 ? error.message : "Senden hat nicht geklappt. Bitte versuch es noch einmal."); return; }
    const next = data as Chat;
    setChat(next); setText("");
    if (!token && next?.token) { setToken(next.token); try { localStorage.setItem(idKey, next.token); } catch { /* egal */ } }
    window.setTimeout(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }), 50);
  }

  async function copyLink() {
    if (!token) return;
    try { await navigator.clipboard.writeText(`${window.location.origin}/d/${slug}?chat=${token}`); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* egal */ }
  }

  if (!open) return <button type="button" className="siteChatButton" onClick={() => setOpen(true)} aria-label="Chat öffnen">✉ Chat{unread && <i aria-label="Neue Antwort" />}</button>;

  return <div className="siteChatBox" role="dialog" aria-label={`Chat mit ${dominaName}`}>
    <div className="siteChatHead"><div><strong>Chat mit {dominaName}</strong><small>Diskret über House of Doms</small></div><button type="button" onClick={() => setOpen(false)} aria-label="Chat schließen">×</button></div>
    <div className="siteChatList" ref={listRef}>
      {messages.length === 0 && <p className="siteChatHint">Schreib {dominaName} direkt hier. Du brauchst kein Konto. Wenn du eine E-Mail angibst, bekommst du einen Hinweis, sobald sie antwortet.</p>}
      {messages.map(m => <div key={m.id} className={`siteChatMsg ${m.from}`}><p>{m.text}</p><small>{time(m.at)}</small></div>)}
    </div>
    {token && <div className="siteChatLink"><span>Dein Chat-Link zum Wiederkommen</span><button type="button" onClick={() => void copyLink()}>{copied ? "Kopiert" : "Link kopieren"}</button></div>}
    <form onSubmit={send}>
      {!token && <div className="siteChatFields"><input placeholder="Dein Name" value={name} onChange={e => setName(e.target.value)} maxLength={60} required /><input type="email" placeholder="E-Mail (freiwillig)" value={email} onChange={e => setEmail(e.target.value)} maxLength={200} /></div>}
      {token && chat && !chat.has_email && <input className="siteChatEmail" type="email" placeholder="E-Mail für Antwort-Hinweis (freiwillig)" value={email} onChange={e => setEmail(e.target.value)} maxLength={200} />}
      <input className="siteChatTrap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={e => setWebsite(e.target.value)} placeholder="Website" />
      <div className="siteChatSend"><textarea rows={2} placeholder="Deine Nachricht …" value={text} onChange={e => setText(e.target.value)} maxLength={2000} required /><button disabled={sending}>{sending ? "…" : "Senden"}</button></div>
      {error && <p className="siteChatError">{error}</p>}
      <p className="siteChatPrivacy">Deine Nachrichten sieht nur {dominaName}. Chats werden 3 Monate nach der letzten Nachricht gelöscht. <a href="/datenschutz" target="_blank">Datenschutz</a></p>
    </form>
  </div>;
}
