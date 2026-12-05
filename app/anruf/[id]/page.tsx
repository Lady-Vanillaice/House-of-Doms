"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { CallConnection, getLocalMedia, eur, mmss, type CallMode, type CallRole } from "../../../lib/calls/webrtc";
import "../../telefon/telefon.css";

type CallInfo = {
  id: string; mode: CallMode; status: string; my_role: CallRole; other_name: string; creator_id: string;
  price_per_minute_cents: number; tips_enabled: boolean; created_at: string; answered_at: string | null;
};
type Tick = {
  status: string; end_reason: string | null; seconds: number; billed_minutes: number; billed_cents: number;
  tip_cents: number; balance_cents: number | null; minutes_left: number | null;
};

const TIP_AMOUNTS = [500, 1000, 2000, 5000];
const ENDED = ["ended", "declined", "missed", "cancelled"];

export default function CallRoomPage() {
  const params = useParams<{ id: string }>();
  const callId = String(params?.id || "");
  const [info, setInfo] = useState<CallInfo | null>(null);
  const [tick, setTick] = useState<Tick | null>(null);
  const [msg, setMsg] = useState("");
  const [conn, setConn] = useState<string>("");
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const connection = useRef<CallConnection | null>(null);
  const stream = useRef<MediaStream | null>(null);
  // Verhindert, dass zwei Aufrufe gleichzeitig Mikrofon/Kamera holen und zwei Verbindungen bauen.
  const joining = useRef(false);

  const status = tick?.status || info?.status || "";
  const ended = ENDED.includes(status);

  const hangUpLocal = useCallback(() => {
    connection.current?.close();
    connection.current = null;
    stream.current = null;
  }, []);

  // Gespräch laden
  useEffect(() => {
    void (async () => {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        window.location.href = `/anmelden?next=/anruf/${callId}`;
        return;
      }
      const { data, error } = await supabase.rpc("get_call", { p_call_id: callId });
      const row = ((data as CallInfo[] | null) || [])[0];
      if (error || !row) {
        setMsg("Dieses Gespräch wurde nicht gefunden.");
        return;
      }
      setInfo(row);
    })();
    return () => hangUpLocal();
  }, [callId, hangUpLocal]);

  // Lebenszeichen + Abrechnung alle 5 Sekunden
  useEffect(() => {
    if (!info || ended) return;
    const supabase = createClient();
    let active = true;
    const run = async () => {
      const { data, error } = await supabase.rpc("call_tick", { p_call_id: callId });
      if (!active) return;
      if (error) {
        setMsg(error.message);
        return;
      }
      const t = ((data as Tick[] | null) || [])[0];
      if (t) setTick(t);
    };
    void run();
    const timer = setInterval(() => void run(), 5_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [info, callId, ended]);

  // Laufende Sekunden lokal hochzählen (zwischen den Abfragen)
  const [localSeconds, setLocalSeconds] = useState(0);
  useEffect(() => {
    if (tick) setLocalSeconds(tick.seconds);
  }, [tick]);
  useEffect(() => {
    if (status !== "active") return;
    const t = setInterval(() => setLocalSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  // Medien und Verbindung starten
  const join = useCallback(async () => {
    if (!info || connection.current || joining.current) return;
    joining.current = true;
    try {
      const media = await getLocalMedia(info.mode);
      stream.current = media;
      if (localRef.current && info.mode === "video") {
        localRef.current.srcObject = media;
      }
      const supabase = createClient();
      const c = new CallConnection(supabase, callId, info.my_role, media, {
        onRemoteStream: (remote) => {
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = remote;
            void remoteAudioRef.current.play().catch(() => {});
          }
          if (remoteRef.current && info.mode === "video") {
            remoteRef.current.srcObject = remote;
            setHasRemoteVideo(remote.getVideoTracks().length > 0);
          }
        },
        onState: (state) => setConn(state),
        onBye: () => {
          void createClient().rpc("call_tick", { p_call_id: callId }).then(({ data }) => {
            const t = ((data as Tick[] | null) || [])[0];
            if (t) setTick(t);
          });
        },
      });
      connection.current = c;
      await c.start();
      setJoined(true);
    } catch (err) {
      joining.current = false;
      setMsg(err instanceof Error ? err.message : "Verbindung fehlgeschlagen.");
    }
  }, [info, callId]);

  // Anrufer:in betritt den Raum sofort (wartet aufs Annehmen), Domina nach dem Annehmen.
  useEffect(() => {
    if (!info || joined || ended) return;
    if (info.my_role === "caller") void join();
    else if (status === "active") void join();
  }, [info, joined, ended, status, join]);

  useEffect(() => {
    if (ended) hangUpLocal();
  }, [ended, hangUpLocal]);

  // Von /telefon mit „Annehmen“ gekommen: direkt annehmen.
  const autoAnswered = useRef(false);
  useEffect(() => {
    if (!info || autoAnswered.current || info.my_role !== "creator" || info.status !== "ringing") return;
    if (new URLSearchParams(window.location.search).get("annehmen") !== "1") return;
    autoAnswered.current = true;
    void answer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  async function answer() {
    setBusy(true);
    setMsg("");
    const supabase = createClient();
    const { error } = await supabase.rpc("answer_call", { p_call_id: callId });
    setBusy(false);
    if (error) {
      setMsg(error.message);
      return;
    }
    const { data } = await supabase.rpc("call_tick", { p_call_id: callId });
    const t = ((data as Tick[] | null) || [])[0];
    if (t) setTick(t);
    // Die Verbindung startet der Effekt, sobald der Status „active“ ist.
  }

  async function hangUp() {
    setBusy(true);
    hangUpLocal();
    const supabase = createClient();
    await supabase.rpc("end_call", { p_call_id: callId });
    const { data } = await supabase.rpc("call_tick", { p_call_id: callId });
    const t = ((data as Tick[] | null) || [])[0];
    if (t) setTick(t);
    setBusy(false);
  }

  async function tip(amount: number) {
    if (!info) return;
    setMsg("");
    const supabase = createClient();
    const { error } = await supabase.rpc("send_call_tip", { p_creator_id: info.creator_id, p_amount_cents: amount, p_call_id: callId });
    if (error) setMsg(error.message);
    else setMsg(`${eur(amount)} Trinkgeld gesendet. Danke!`);
    const { data } = await supabase.rpc("call_tick", { p_call_id: callId });
    const t = ((data as Tick[] | null) || [])[0];
    if (t) setTick(t);
  }

  function toggleMute() {
    stream.current?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted(!muted);
  }
  function toggleCam() {
    stream.current?.getVideoTracks().forEach((t) => (t.enabled = camOff));
    setCamOff(!camOff);
  }

  if (!info) {
    return (
      <main className="callRoom">
        <div />
        <div className="callStage"><p>{msg || "Gespräch wird geladen …"}</p></div>
        <div className="callBar"><Link className="hotlineBtn ghost" href="/dashboard">Zurück</Link></div>
      </main>
    );
  }

  const isCaller = info.my_role === "caller";
  const label = info.mode === "video" ? "Videoanruf" : "Telefonat";
  const statusText =
    status === "ringing"
      ? isCaller ? "Es klingelt …" : `${info.other_name} ruft an`
      : status === "active"
        ? conn === "connected" ? "Verbunden" : "Verbindung wird aufgebaut …"
        : status === "declined" ? "Abgelehnt"
        : status === "missed" ? "Nicht angenommen"
        : status === "cancelled" ? "Abgebrochen"
        : `Beendet${tick?.end_reason ? ` · ${tick.end_reason}` : ""}`;

  return (
    <main className="callRoom">
      <div className="callTop">
        <div>
          <h1>{label} mit {info.other_name}</h1>
          <small>{eur(info.price_per_minute_cents)} pro angefangener Minute · {statusText}</small>
        </div>
        {status === "active" && <div className="callTimer">{mmss(localSeconds)}</div>}
      </div>

      <div className="callStage">
        {info.mode === "video" && <video ref={remoteRef} className="remote" autoPlay playsInline style={{ display: hasRemoteVideo && !ended ? "block" : "none" }} />}
        {(!hasRemoteVideo || ended || info.mode === "phone") && (
          <div className="callAvatar">
            <div>{info.other_name.slice(0, 1).toUpperCase()}</div>
            <strong>{info.other_name}</strong>
            <span>{statusText}</span>
          </div>
        )}
        {info.mode === "video" && !ended && <video ref={localRef} className="local" autoPlay playsInline muted />}
        <audio ref={remoteAudioRef} autoPlay />
      </div>

      <div>
        {msg && <p className="hotlineMsg" style={{ textAlign: "center" }}>{msg}</p>}
        {tick && (
          <p style={{ textAlign: "center", color: "#b9adb1" }}>
            {tick.billed_minutes} Min. · {eur(tick.billed_cents)}
            {tick.tip_cents > 0 ? ` · Trinkgeld ${eur(tick.tip_cents)}` : ""}
            {isCaller && tick.balance_cents !== null ? ` · Guthaben ${eur(tick.balance_cents)} (reicht noch ca. ${tick.minutes_left} Min.)` : ""}
          </p>
        )}
        <div className="callBar">
          {!isCaller && status === "ringing" && (
            <>
              <button className="hotlineBtn green" onClick={() => void answer()} disabled={busy}>Annehmen</button>
              <button className="hotlineBtn ghost" onClick={() => void hangUp()} disabled={busy}>Ablehnen</button>
            </>
          )}
          {!ended && (status === "active" || isCaller) && (
            <>
              <button className="hotlineBtn ghost" onClick={toggleMute}>{muted ? "Mikro an" : "Stumm"}</button>
              {info.mode === "video" && <button className="hotlineBtn ghost" onClick={toggleCam}>{camOff ? "Kamera an" : "Kamera aus"}</button>}
              <button className="hotlineBtn" onClick={() => void hangUp()} disabled={busy}>{status === "ringing" ? "Abbrechen" : "Auflegen"}</button>
            </>
          )}
          {ended && <Link className="hotlineBtn ghost" href={isCaller ? "/guthaben" : "/telefon"}>{isCaller ? "Zum Guthaben" : "Zur Hotline"}</Link>}
        </div>
        {isCaller && info.tips_enabled && (status === "active" || status === "ended") && (
          <div className="tipRow">
            <small style={{ alignSelf: "center", color: "#b9adb1" }}>Trinkgeld:</small>
            {TIP_AMOUNTS.map((a) => <button key={a} onClick={() => void tip(a)}>{eur(a)}</button>)}
          </div>
        )}
      </div>
    </main>
  );
}
