"use client";

import { useState } from "react";
import { Users } from "lucide-react";
import type { PresenceStatus } from "@/realtime/events";
import { initials } from "@/ui/lib/format";

const SIZES = {
  xs: "size-7 text-[10px]",
  sm: "size-9 text-xs",
  md: "size-11 text-sm",
  lg: "size-14 text-base",
  xl: "size-20 text-xl",
} as const;

const PRESENCE: Record<PresenceStatus, { color: string; label: string }> = {
  online: { color: "bg-success", label: "En ligne" },
  away: { color: "bg-amber", label: "Absent" },
  dnd: { color: "bg-danger", label: "Ne pas déranger" },
  offline: { color: "bg-faint", label: "Hors ligne" },
};

export function presenceLabel(status: PresenceStatus | undefined) {
  return PRESENCE[status ?? "offline"].label;
}

export function Avatar({
  name,
  color,
  src,
  size = "md",
  presence,
  group = false,
}: {
  name: string;
  color: string;
  /** Photo de profil ou icône de groupe ; à défaut (ou si elle ne charge pas), initiales ou pictogramme sur fond de couleur. */
  src?: string | null;
  size?: keyof typeof SIZES;
  presence?: PresenceStatus;
  group?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const photo = src && failed !== src ? src : null;
  return (
    <span className="relative inline-flex shrink-0">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- photo privée servie par l'API authentifiée
        <img
          src={photo}
          alt=""
          loading="lazy"
          onError={() => setFailed(photo)}
          className={`${SIZES[size]} rounded-full bg-panel object-cover`}
        />
      ) : (
        <span
          className={`${SIZES[size]} inline-flex items-center justify-center rounded-full font-semibold text-white`}
          style={{
            background: `linear-gradient(135deg, ${color}, ${color}b3)`,
          }}
          aria-hidden
        >
          {group ? <Users className="size-1/2" /> : initials(name)}
        </span>
      )}
      {presence && (
        <span
          className={`absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-surface ${PRESENCE[presence].color}`}
          title={PRESENCE[presence].label}
          aria-label={PRESENCE[presence].label}
        />
      )}
    </span>
  );
}
