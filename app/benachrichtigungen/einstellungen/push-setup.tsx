"use client";

import { useEffect, useState } from "react";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type State = "checking" | "unsupported" | "ios-install" | "denied" | "off" | "on";

/** Push auf diesem Gerät ein-/ausschalten, Test-Push, iPhone-Hilfe. */
export default function PushSetup({ onEnabled }: { onEnabled?: () => void }) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    (async () => {
      const ua = navigator.userAgent;
      const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Mac") && "ontouchend" in document);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") { setState("denied"); return; }
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setBusy(true); setMsg("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "denied" : "off"); setMsg("Ohne Erlaubnis kann dein Handy keine Push-Nachrichten anzeigen."); return; }
      const keyRes = await fetch("/api/push/public-key", { cache: "no-store" });
      const keyJson = await keyRes.json();
      if (!keyRes.ok || !keyJson.publicKey) throw new Error(keyJson.error || "Push ist gerade nicht verfügbar.");
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(keyJson.publicKey) });
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Gerät konnte nicht angemeldet werden.");
      setState("on"); setMsg("Push ist auf diesem Gerät an."); onEnabled?.();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Push konnte nicht eingeschaltet werden.");
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMsg("");
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("off"); setMsg("Push ist auf diesem Gerät aus.");
    } finally { setBusy(false); }
  }

  async function test() {
    setBusy(true); setMsg("");
    const res = await fetch("/api/push/test", { method: "POST" });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? `Test-Push verschickt an ${json.sent} von ${json.devices} Gerät(en).` : json.error || "Test-Push fehlgeschlagen.");
  }

  return <div className="pushSetup" data-state={state}>
    <strong>Push auf diesem Gerät</strong>
    {state === "checking" && <p>Prüfe Gerät …</p>}
    {state === "ios-install" && <p>Auf dem iPhone geht Push nur aus der installierten App: In Safari unten auf <b>Teilen</b> tippen, dann <b>„Zum Home-Bildschirm“</b>. Danach House of Doms vom Home-Bildschirm öffnen und hier Push einschalten (ab iOS 16.4).</p>}
    {state === "unsupported" && <p>Dieser Browser kann keine Push-Nachrichten. Nimm Chrome, Edge, Firefox oder auf dem iPhone die installierte App.</p>}
    {state === "denied" && <p>Benachrichtigungen sind für diese Seite blockiert. Erlaube sie in den Browser- bzw. Handy-Einstellungen und lade die Seite neu.</p>}
    {state === "off" && <><p>Neue Buchungen, Nachrichten und Anrufe klingeln auf deinem Handy, auch wenn die App zu ist.</p><button type="button" className="saveNotify" disabled={busy} onClick={() => void enable()}>{busy ? "Einen Moment …" : "Push einschalten"}</button></>}
    {state === "on" && <><p>Push ist an. Schalte es auf jedem Handy oder Computer einzeln ein, auf dem du benachrichtigt werden willst.</p><div className="pushButtons"><button type="button" className="saveNotify" disabled={busy} onClick={() => void test()}>Test-Push senden</button><button type="button" className="pushOff" disabled={busy} onClick={() => void disable()}>Auf diesem Gerät ausschalten</button></div></>}
    {msg && <p className="pushMsg">{msg}</p>}
  </div>;
}
