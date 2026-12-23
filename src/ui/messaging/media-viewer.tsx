"use client";

import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import type { AttachmentDto } from "@/modules/messaging/application/dto";
import { formatBytes } from "@/ui/lib/format";

export const fileUrl = (id: string, download = false) => `/api/files/${id}${download ? "?download=1" : ""}`;

/**
 * Visionneuse plein écran des images d'un message, dans l'application
 * (une application installée n'a pas d'onglet vers lequel revenir).
 */
export function MediaViewer({ images, index, onIndex, onClose }: { images: AttachmentDto[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const image = images[index];
  const multiple = images.length > 1;
  const go = (delta: number) => onIndex((index + delta + images.length) % images.length);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (multiple && e.key === "ArrowLeft") go(-1);
      if (multiple && e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!image) return null;

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-[70] flex flex-col bg-black/95 text-white" role="dialog" aria-modal="true" aria-label={`Image : ${image.name}`}>
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{image.name}</p>
          <p className="text-xs text-white/60">
            {formatBytes(image.size)}
            {multiple && ` · ${index + 1} / ${images.length}`}
          </p>
        </div>
        <a href={fileUrl(image.id, true)} download={image.name} className="btn bg-white/10 py-2 text-white hover:bg-white/20">
          <Download className="size-4" /> <span className="hidden sm:inline">Télécharger</span>
        </a>
        <button onClick={onClose} className="inline-flex size-10 items-center justify-center rounded-xl text-white/80 hover:bg-white/10" aria-label="Fermer">
          <X className="size-5" />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4" onClick={onClose}>
        {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi par l'API authentifiée */}
        <img src={fileUrl(image.id)} alt={image.name} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
        {multiple && (
          <>
            <button onClick={(e) => (e.stopPropagation(), go(-1))} className="absolute left-2 inline-flex size-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 md:left-6" aria-label="Image précédente">
              <ChevronLeft className="size-6" />
            </button>
            <button onClick={(e) => (e.stopPropagation(), go(1))} className="absolute right-2 inline-flex size-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 md:right-6" aria-label="Image suivante">
              <ChevronRight className="size-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
