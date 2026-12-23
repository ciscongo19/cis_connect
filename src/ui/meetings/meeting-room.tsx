"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CalendarX2, Check, Copy, Hourglass, LogIn, Mic, MicOff, SendHorizontal, Users, Video, VideoOff } from "lucide-react";
import { MAX_GUEST_NAME_LENGTH } from "@/modules/meetings/domain/meeting";
import type { MeetingPublicInfo } from "@/modules/meetings/application/meeting-service";
import { Avatar } from "@/ui/components/avatar";
import { Alert, PageSkeleton, Spinner } from "@/ui/components/common";
import { copyText } from "@/ui/lib/clipboard";
import { formatDateTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { Logo } from "@/ui/shell/logo";
import { MeetingScreen } from "./meeting-screen";
import { useMeetingRoom, type MeetingPhase } from "./use-meeting-room";

export interface MeetingViewer {
  name: string;
  avatarColor: string;
  avatarUrl: string | null;
}

const PRESENCE_REFRESH_MS = 8000;

/** Mise en page des écrans hors salle : aucune navigation, une personne extérieure n'y a pas accès. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <main className="pt-safe pb-safe flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-8">
      <Logo subtitle={false} />
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}

const FINAL_SCREENS: Partial<Record<MeetingPhase, { title: string; text: string }>> = {
  left: { title: "Vous avez quitté la réunion", text: "Vous pouvez y revenir tant qu'elle n'est pas terminée." },
  denied: { title: "Entrée refusée", text: "L'organisateur n'a pas accepté votre demande." },
  removed: { title: "Vous avez été expulsé(e) de la réunion", text: "L'organisateur a mis fin à votre participation." },
  ended: { title: "La réunion est terminée", text: "L'organisateur y a mis fin pour tout le monde." },
};

function Message({ title, text, children }: { title: string; text?: string | null; children?: ReactNode }) {
  return (
    <div className="panel p-6 text-center">
      <span className="mb-3 inline-flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
        <CalendarX2 className="size-5" />
      </span>
      <p className="font-semibold">{title}</p>
      {text && <p className="mt-1 text-sm text-muted">{text}</p>}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

/**
 * Page ouverte par le lien de réunion : collègue connecté ou personne extérieure.
 * Elle reste hors de l'espace connecté pour qu'un invité n'en voie rien d'autre que la réunion.
 */
export function MeetingRoom({ code, viewer }: { code: string; viewer: MeetingViewer | null }) {
  const { data: info, error: infoError, reload } = useApi<MeetingPublicInfo & { present: number }>(`/api/meetings/${code}/public`);
  const room = useMeetingRoom(code);
  const { phase, prepareMedia, localStream, mic, cam, toggleMic, toggleCam } = room;
  const [name, setName] = useState("");
  const [copied, setCopied] = useState(false);
  const closed = info?.state === "ENDED" || info?.state === "CANCELLED";

  // Aperçu de la caméra dès l'arrivée sur la page, comme sur Google Meet.
  useEffect(() => {
    if (phase === "prejoin" && info && !closed) void prepareMedia();
  }, [phase, info, closed, prepareMedia]);

  useEffect(() => {
    if (phase !== "prejoin") return;
    const timer = setInterval(reload, PRESENCE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [phase, reload]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void room.join(viewer ? null : name);
  };

  if (phase === "joined") return <MeetingScreen room={room} code={code} title={info?.title ?? "Réunion"} />;

  if (infoError) {
    return (
      <Frame>
        <Message title="Réunion introuvable" text={infoError}>
          <Link href="/reunions/rejoindre" className="btn-ghost">Saisir un autre code</Link>
        </Message>
      </Frame>
    );
  }
  if (!info) {
    return (
      <Frame>
        <PageSkeleton />
      </Frame>
    );
  }

  if (phase === "waiting") {
    return (
      <Frame>
        <div className="panel p-6 text-center" role="status">
          <span className="mb-3 inline-flex size-12 animate-pulse items-center justify-center rounded-2xl bg-amber/15 text-amber">
            <Hourglass className="size-5" />
          </span>
          <p className="font-semibold">En attente de l&apos;organisateur</p>
          <p className="mt-1 text-sm text-muted">{info.hostName} va être prévenu(e) de votre demande pour « {info.title} ». Restez sur cette page.</p>
          <button className="btn-ghost mt-4" onClick={room.leave}>Annuler ma demande</button>
        </div>
      </Frame>
    );
  }

  const final = FINAL_SCREENS[phase];
  if (final || phase === "error") {
    return (
      <Frame>
        <Message title={final?.title ?? "Impossible de rejoindre la réunion"} text={final?.text ?? room.error}>
          {(phase === "left" || phase === "error") && !closed && (
            // Rechargement : repart d'une page d'entrée neuve, caméra comprise.
            <button className="btn-primary" onClick={() => window.location.reload()}>
              <LogIn className="size-4" /> Rejoindre à nouveau
            </button>
          )}
          {viewer && <Link href="/reunions" className="btn-ghost">Mes réunions</Link>}
        </Message>
      </Frame>
    );
  }

  if (closed) {
    return (
      <Frame>
        <Message title={info.title} text={info.state === "CANCELLED" ? "Cette réunion a été annulée." : "Cette réunion est terminée."}>
          {viewer && <Link href="/reunions" className="btn-ghost">Mes réunions</Link>}
        </Message>
      </Frame>
    );
  }

  const guestBlocked = !viewer && !info.allowGuests;
  const connecting = phase === "connecting";
  const nextLogin = `/connexion?next=${encodeURIComponent(`/reunions/${code}`)}`;

  return (
    <Frame>
      <form onSubmit={submit} className="panel space-y-4 p-5">
        <div>
          <h1 className="text-xl font-semibold break-words">{info.title}</h1>
          <p className="mt-0.5 text-sm text-muted">{formatDateTime(info.startsAt)} · organisée par {info.hostName}</p>
          {info.description && <p className="mt-2 text-sm whitespace-pre-wrap text-soft">{info.description}</p>}
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted">
            <Users className="size-3.5" /> {info.present === 0 ? "Personne pour l'instant" : `${info.present} présent${info.present > 1 ? "s" : ""}`}
          </p>
        </div>

        <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
          {localStream && cam && localStream.getVideoTracks().length > 0 ? (
            <video
              ref={(el) => {
                if (el && el.srcObject !== localStream) el.srcObject = localStream;
              }}
              autoPlay
              playsInline
              muted
              className="size-full -scale-x-100 object-cover"
            />
          ) : (
            <div className="flex size-full items-center justify-center">
              {viewer ? <Avatar name={viewer.name} color={viewer.avatarColor} src={viewer.avatarUrl} size="xl" /> : <VideoOff className="size-8 text-white/40" />}
            </div>
          )}
          <div className="absolute inset-x-0 bottom-2 flex justify-center gap-2">
            <button type="button" onClick={toggleMic} aria-label={mic ? "Couper le micro" : "Activer le micro"} title={mic ? "Couper le micro" : "Activer le micro"} className={`inline-flex size-10 items-center justify-center rounded-full ${mic ? "bg-white/20 text-white hover:bg-white/30" : "bg-danger text-white"}`}>
              {mic ? <Mic className="size-4" /> : <MicOff className="size-4" />}
            </button>
            <button type="button" onClick={toggleCam} aria-label={cam ? "Couper la caméra" : "Activer la caméra"} title={cam ? "Couper la caméra" : "Activer la caméra"} className={`inline-flex size-10 items-center justify-center rounded-full ${cam ? "bg-white/20 text-white hover:bg-white/30" : "bg-danger text-white"}`}>
              {cam ? <Video className="size-4" /> : <VideoOff className="size-4" />}
            </button>
          </div>
        </div>
        {room.mediaWarning && <Alert tone="info">{room.mediaWarning}</Alert>}

        {guestBlocked ? (
          <>
            <Alert tone="info">Cette réunion est réservée aux collaborateurs de l&apos;entreprise.</Alert>
            <Link href={nextLogin} className="btn-primary w-full py-3">
              <LogIn className="size-4" /> Se connecter
            </Link>
          </>
        ) : (
          <>
            {!viewer && (
              <div>
                <label className="label" htmlFor="guest-name">Votre nom</label>
                <input id="guest-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_GUEST_NAME_LENGTH} autoComplete="name" required minLength={2} placeholder="Prénom et nom" />
              </div>
            )}
            <button className="btn-primary w-full py-3" disabled={connecting || (!viewer && name.trim().length < 2)}>
              {connecting ? <Spinner className="size-4" /> : viewer ? <LogIn className="size-4" /> : <SendHorizontal className="size-4" />} {viewer ? "Rejoindre la réunion" : "Demander à participer"}
            </button>
            {viewer ? (
              <p className="text-center text-xs text-muted">Connecté(e) en tant que {viewer.name}</p>
            ) : (
              <p className="text-center text-xs text-muted">
                L&apos;organisateur doit accepter votre demande. Vous avez un compte ? <Link href={nextLogin} className="text-brand hover:underline">Se connecter</Link>
              </p>
            )}
          </>
        )}

        <button
          type="button"
          className="flex w-full items-center justify-center gap-2 border-t border-line pt-3 text-xs text-muted hover:text-ink"
          onClick={async () => {
            if (await copyText(`${window.location.origin}/reunions/${code}`)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }
          }}
        >
          {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />} <span className="font-mono">{code}</span> · {copied ? "Lien copié" : "Copier le lien"}
        </button>
      </form>
    </Frame>
  );
}
