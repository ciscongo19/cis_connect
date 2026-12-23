"use client";

import { useEffect, useState } from "react";
import { ImageOff, X } from "lucide-react";
import type { MessageDto } from "@/modules/messaging/application/dto";
import { Spinner } from "@/ui/components/common";
import { errorMessage } from "@/ui/lib/api";
import { VoicePlayer } from "./voice";

/** Pastille « 1 » des médias à vue unique. */
export function ViewOnceMark({ active = true }: { active?: boolean }) {
  return (
    <span className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-dashed text-[11px] font-bold ${active ? "border-brand text-brand" : "border-faint text-faint"}`} aria-hidden>
      1
    </span>
  );
}

/**
 * Bulle d'un média à vue unique. Le fichier est demandé une seule fois au serveur et n'existe qu'en mémoire
 * le temps de la consultation : il disparaît à la fermeture, sans téléchargement ni transfert possible.
 */
export function ViewOnceBubble({ message, mine, onOpened }: { message: MessageDto; mine: boolean; onOpened: () => void }) {
  const info = message.viewOnce!;
  const label = info.kind === "image" ? "Photo" : "Message vocal";
  const [media, setMedia] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (media) URL.revokeObjectURL(media);
    setMedia(null);
  };

  useEffect(() => {
    if (!media) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        URL.revokeObjectURL(media);
        setMedia(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [media]);

  const open = async () => {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/messages/${message.id}/view-once`, { method: "POST", credentials: "same-origin" });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Ouverture impossible.");
      }
      setMedia(URL.createObjectURL(await response.blob()));
      onOpened();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  if (mine) {
    const opened = info.openedBy > 0;
    return (
      <span className="flex items-center gap-2 py-0.5 pr-2">
        <ViewOnceMark active={!opened} />
        <span>
          {label}
          <span className="block text-[11px] text-muted">{opened ? (message.recipients > 1 ? `Ouverte par ${info.openedBy}/${message.recipients}` : "Ouverte") : "Vue unique"}</span>
        </span>
      </span>
    );
  }

  return (
    <>
      {/* La visionneuse reste montée après le passage à « Ouverte », jusqu'à sa fermeture. */}
      {info.opened || !info.available ? (
        <span className="flex items-center gap-2 py-0.5 pr-2 text-muted italic">
          {info.opened ? <ViewOnceMark active={false} /> : <ImageOff className="size-5" />}
          {info.opened ? "Ouverte" : "Média expiré"}
        </span>
      ) : (
        <button type="button" onClick={open} disabled={pending} className="flex items-center gap-2 py-0.5 pr-2 text-left font-medium">
          {pending ? <Spinner className="size-5" /> : <ViewOnceMark />}
          <span>
            {label}
            <span className="block text-[11px] font-normal text-muted">Vue unique · appuyez pour {info.kind === "image" ? "voir" : "écouter"}</span>
          </span>
        </button>
      )}
      {error && <span className="block text-xs text-danger">{error}</span>}
      {media && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white" role="dialog" aria-modal="true" aria-label={label} onContextMenu={(e) => e.preventDefault()}>
          <div className="pt-safe flex items-center gap-3 px-4 py-3">
            <ViewOnceMark />
            <p className="min-w-0 flex-1 text-sm">
              {message.author.name}
              <span className="block text-xs text-white/60">Ce média disparaît à la fermeture.</span>
            </p>
            <button onClick={close} className="inline-flex size-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Fermer">
              <X className="size-5" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center p-4">
            {info.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element -- image privée en mémoire, jamais mise en cache
              <img src={media} alt={label} draggable={false} className="max-h-full max-w-full object-contain select-none" />
            ) : (
              <div className="w-full max-w-sm rounded-2xl bg-white/10 p-4">
                <VoicePlayer src={media} />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
