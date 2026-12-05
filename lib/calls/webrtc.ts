// Direkte Telefon-/Videoverbindung zwischen zwei Browsern (WebRTC).
//
// Ton und Bild laufen direkt zwischen Kund:in und Domina. Supabase Realtime wird nur
// für den Verbindungsaufbau (Angebot/Antwort/ICE) genutzt. In Mobilfunknetzen
// klappt eine direkte Verbindung nicht immer; dafür kann ein TURN-Server über
// NEXT_PUBLIC_TURN_URL / NEXT_PUBLIC_TURN_USERNAME / NEXT_PUBLIC_TURN_CREDENTIAL
// eingetragen werden (z. B. Cloudflare Calls TURN oder metered.ca).

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export type CallRole = "caller" | "creator";
export type CallMode = "phone" | "video";

type Signal =
  | { type: "hello"; from: CallRole }
  | { type: "offer"; from: CallRole; sdp: RTCSessionDescriptionInit }
  | { type: "answer"; from: CallRole; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; from: CallRole; candidate: RTCIceCandidateInit }
  | { type: "bye"; from: CallRole };

export function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
  const turn = process.env.NEXT_PUBLIC_TURN_URL;
  if (turn) {
    servers.push({
      urls: turn.split(",").map((u) => u.trim()).filter(Boolean),
      username: process.env.NEXT_PUBLIC_TURN_USERNAME,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
    });
  }
  return servers;
}

export type CallConnectionEvents = {
  onRemoteStream: (stream: MediaStream) => void;
  onState: (state: RTCPeerConnectionState | "waiting") => void;
  onBye: () => void;
};

/**
 * Baut die Verbindung auf. Die anrufende Person erstellt das Angebot, sobald die
 * Domina im Raum ist (Domina schickt "hello" nach dem Annehmen).
 */
export class CallConnection {
  private pc: RTCPeerConnection;
  private channel: RealtimeChannel | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private closed = false;

  constructor(
    private supabase: SupabaseClient,
    private callId: string,
    private role: CallRole,
    private local: MediaStream,
    private events: CallConnectionEvents,
  ) {
    this.pc = new RTCPeerConnection({ iceServers: iceServers() });
    local.getTracks().forEach((t) => this.pc.addTrack(t, local));
    this.pc.ontrack = (e) => {
      const [stream] = e.streams;
      if (stream) this.events.onRemoteStream(stream);
    };
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ type: "ice", from: this.role, candidate: e.candidate.toJSON() });
    };
    this.pc.onconnectionstatechange = () => this.events.onState(this.pc.connectionState);
  }

  async start() {
    this.events.onState("waiting");
    this.channel = this.supabase.channel(`call:${this.callId}`, { config: { broadcast: { self: false } } });
    this.channel.on("broadcast", { event: "signal" }, ({ payload }) => {
      void this.handle(payload as Signal);
    });
    await new Promise<void>((resolve) => {
      this.channel!.subscribe((status) => {
        if (status === "SUBSCRIBED") resolve();
      });
    });
    this.send({ type: "hello", from: this.role });
  }

  private send(signal: Signal) {
    if (!this.channel || this.closed) return;
    void this.channel.send({ type: "broadcast", event: "signal", payload: signal });
  }

  private async handle(s: Signal) {
    if (this.closed || s.from === this.role) return;
    try {
      if (s.type === "hello") {
        if (this.role === "caller") await this.makeOffer();
        else this.send({ type: "hello", from: this.role });
      } else if (s.type === "offer" && this.role === "creator") {
        await this.pc.setRemoteDescription(s.sdp);
        await this.flushIce();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.send({ type: "answer", from: this.role, sdp: answer });
      } else if (s.type === "answer" && this.role === "caller") {
        if (this.pc.signalingState === "have-local-offer") {
          await this.pc.setRemoteDescription(s.sdp);
          await this.flushIce();
        }
      } else if (s.type === "ice") {
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(s.candidate);
        else this.pendingIce.push(s.candidate);
      } else if (s.type === "bye") {
        this.events.onBye();
      }
    } catch (err) {
      console.warn("[call] Signalisierung fehlgeschlagen", err);
    }
  }

  private async makeOffer() {
    // Wird aufgerufen, sobald die Domina (neu) im Raum ist, z. B. auch nach einem Neuladen.
    if (this.pc.connectionState === "connected") return;
    if (this.pc.signalingState === "have-local-offer" && this.pc.localDescription) {
      this.send({ type: "offer", from: this.role, sdp: this.pc.localDescription.toJSON() });
      return;
    }
    const offer = await this.pc.createOffer({ iceRestart: this.pc.remoteDescription !== null });
    await this.pc.setLocalDescription(offer);
    this.send({ type: "offer", from: this.role, sdp: offer });
  }

  private async flushIce() {
    const list = this.pendingIce;
    this.pendingIce = [];
    for (const c of list) await this.pc.addIceCandidate(c).catch(() => {});
  }

  close(sayBye = true) {
    if (this.closed) return;
    if (sayBye) this.send({ type: "bye", from: this.role });
    this.closed = true;
    this.pc.close();
    this.local.getTracks().forEach((t) => t.stop());
    if (this.channel) void this.supabase.removeChannel(this.channel);
  }
}

export async function getLocalMedia(mode: CallMode): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Dein Browser unterstützt keine Anrufe. Bitte nutze einen aktuellen Browser (Chrome, Safari, Firefox).");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: mode === "video" ? { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });
  } catch {
    throw new Error(
      mode === "video"
        ? "Bitte erlaube den Zugriff auf Kamera und Mikrofon."
        : "Bitte erlaube den Zugriff auf das Mikrofon.",
    );
  }
}

export const eur = (cents: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((cents || 0) / 100);

export const mmss = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** Kurzer Klingelton über WebAudio (ohne Audiodatei). */
export function createRinger() {
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const beep = () => {
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const offset of [0, 0.45]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, now + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.4);
    }
  };
  return {
    /** Muss nach einem Klick aufgerufen werden, sonst blockiert der Browser den Ton. */
    unlock() {
      if (!ctx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctor) ctx = new Ctor();
      }
      void ctx?.resume();
    },
    start() {
      if (timer) return;
      beep();
      timer = setInterval(beep, 2000);
      if ("vibrate" in navigator) navigator.vibrate?.([400, 200, 400]);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
