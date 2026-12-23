"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

export const MAX_VOICE_SECONDS = 5 * 60;

/** Formats par ordre de préférence : Opus (Chrome, Firefox, Edge), puis AAC (Safari). */
const FORMATS = [
  { mime: "audio/webm;codecs=opus", extension: "webm" },
  { mime: "audio/ogg;codecs=opus", extension: "ogg" },
  { mime: "audio/webm", extension: "webm" },
  { mime: "audio/mp4", extension: "m4a" },
];

export function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function mediaUnavailableReason(): string | null {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return "Le micro et la caméra nécessitent une connexion sécurisée (HTTPS).";
  }
  return null;
}

export function mediaErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Accès refusé : autorisez le micro (et la caméra) dans le navigateur.";
  if (name === "NotFoundError") return "Aucun micro ou caméra détecté sur cet appareil.";
  if (name === "NotReadableError") return "Le micro ou la caméra est déjà utilisé par une autre application.";
  return mediaUnavailableReason() ?? "Impossible d'accéder au micro.";
}

type RecorderState = { status: "idle" } | { status: "recording"; seconds: number } | { status: "error"; message: string };

/** Enregistrement d'un message vocal ; `stop(true)` livre le fichier, `stop(false)` l'abandonne. */
export function useVoiceRecorder(onRecorded: (file: File) => void) {
  const [state, setState] = useState<RecorderState>({ status: "idle" });
  const session = useRef<{ recorder: MediaRecorder; stream: MediaStream; timer: ReturnType<typeof setInterval>; keep: boolean } | null>(null);
  const onRecordedRef = useRef(onRecorded);
  useEffect(() => {
    onRecordedRef.current = onRecorded;
  });

  const stop = (keep: boolean) => {
    const current = session.current;
    if (!current) return;
    current.keep = keep;
    clearInterval(current.timer);
    if (current.recorder.state !== "inactive") current.recorder.stop();
    else current.stream.getTracks().forEach((t) => t.stop());
  };

  const start = async () => {
    if (session.current) return;
    const unavailable = mediaUnavailableReason();
    if (unavailable || typeof MediaRecorder === "undefined") {
      return setState({ status: "error", message: unavailable ?? "L'enregistrement audio n'est pas pris en charge par ce navigateur." });
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      return setState({ status: "error", message: mediaErrorMessage(error) });
    }
    const format = FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime));
    const recorder = new MediaRecorder(stream, format ? { mimeType: format.mime, audioBitsPerSecond: 48_000 } : undefined);
    const chunks: Blob[] = [];
    const startedAt = Date.now();

    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const keep = session.current?.keep ?? false;
      session.current = null;
      setState({ status: "idle" });
      if (!keep || Date.now() - startedAt < 700 || chunks.length === 0) return;
      const type = (recorder.mimeType || format?.mime || "audio/webm").split(";")[0];
      const extension = type === "audio/mp4" ? "m4a" : type === "audio/ogg" ? "ogg" : "webm";
      onRecordedRef.current(new File(chunks, `message-vocal-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${extension}`, { type }));
    };

    const timer = setInterval(() => {
      const seconds = (Date.now() - startedAt) / 1000;
      if (seconds >= MAX_VOICE_SECONDS) stop(true);
      else setState({ status: "recording", seconds });
    }, 250);
    session.current = { recorder, stream, timer, keep: false };
    recorder.start(1000);
    setState({ status: "recording", seconds: 0 });
  };

  // Libère le micro si le composant disparaît en cours d'enregistrement.
  useEffect(() => () => stop(false), []);

  return { state, start, stop, dismissError: () => setState({ status: "idle" }) };
}

/** Lecteur compact de message vocal. */
export function VoicePlayer({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);

  // Les fichiers WebM produits par MediaRecorder n'annoncent pas leur durée : on la force en cherchant la fin.
  const onMetadata = () => {
    const el = audio.current;
    if (!el) return;
    if (Number.isFinite(el.duration)) return setDuration(el.duration);
    const resolve = () => {
      el.removeEventListener("timeupdate", resolve);
      if (Number.isFinite(el.duration)) setDuration(el.duration);
      el.currentTime = 0;
    };
    el.addEventListener("timeupdate", resolve);
    el.currentTime = 1e7;
  };

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setPlaying(false));
    else el.pause();
  };

  const progress = duration > 0 ? Math.min(1, position / duration) : 0;

  return (
    <div className="flex w-64 max-w-full items-center gap-3 py-1">
      <button onClick={toggle} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand transition hover:bg-brand-strong" aria-label={playing ? "Pause" : "Écouter le message vocal"}>
        {playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.1}
          value={position}
          onChange={(e) => {
            if (audio.current) audio.current.currentTime = Number(e.target.value);
          }}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-ink [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink"
          style={{ background: `linear-gradient(to right, var(--color-brand) ${progress * 100}%, var(--color-line-strong) ${progress * 100}%)` }}
          aria-label="Position de lecture"
        />
        <span className="mt-1 block text-[11px] text-muted">
          🎤 {playing || position > 0 ? formatClock(position) : formatClock(duration)}
        </span>
      </div>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onLoadedMetadata={onMetadata}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onTimeUpdate={(e) => duration > 0 && setPosition(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => (setPlaying(false), setPosition(0))}
      />
    </div>
  );
}
