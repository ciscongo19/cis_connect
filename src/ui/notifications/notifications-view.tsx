"use client";

import Link from "next/link";
import { AtSign, Bell, CheckCheck, Megaphone, Settings, UsersRound } from "lucide-react";
import { EmptyState, Skeleton } from "@/ui/components/common";
import { api } from "@/ui/lib/api";
import { formatRelative } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";

interface Item {
  id: string;
  type: "MENTION" | "ANNOUNCEMENT" | "GROUP" | "SYSTEM";
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const ICONS = { MENTION: AtSign, ANNOUNCEMENT: Megaphone, GROUP: UsersRound, SYSTEM: Settings };

export function NotificationsView() {
  const { refreshCounters } = useRealtime();
  const { data, reload } = useApi<Item[]>("/api/notifications");
  useSocketEvent("notification:new", reload);

  const markRead = async (ids: string[] | "all") => {
    await api("/api/notifications/read", { json: { ids } }).catch(() => {});
    reload();
    refreshCounters();
  };

  const unread = (data ?? []).filter((n) => !n.readAt).length;

  return (
    <div className="space-y-3 pb-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">{unread > 0 ? `${unread} non lue${unread > 1 ? "s" : ""}` : "Tout est lu"}</p>
        <button className="btn-ghost py-2 text-xs" onClick={() => markRead("all")} disabled={unread === 0}>
          <CheckCheck className="size-4" /> Tout marquer comme lu
        </button>
      </div>
      {data === null ? (
        <Skeleton className="h-80" />
      ) : data.length === 0 ? (
        <div className="panel">
          <EmptyState icon={Bell} title="Aucune notification" text="Mentions, annonces et ajouts à des groupes apparaîtront ici." />
        </div>
      ) : (
        <ul className="panel divide-y divide-line overflow-hidden">
          {data.map((n) => {
            const Icon = ICONS[n.type];
            const content = (
              <>
                <span className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl ${n.readAt ? "bg-panel text-muted" : "bg-brand-soft text-brand"}`}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${n.readAt ? "text-soft" : "font-semibold"}`}>{n.title}</span>
                  {n.body && <span className="block truncate text-xs text-muted">{n.body}</span>}
                </span>
                <span className="shrink-0 text-[11px] text-faint">{formatRelative(n.createdAt)}</span>
                {/* Emplacement réservé : les dates restent alignées, lues ou non. */}
                <span className={`size-2 shrink-0 rounded-full ${n.readAt ? "" : "bg-brand"}`} aria-label={n.readAt ? undefined : "Non lue"} />
              </>
            );
            return (
              <li key={n.id}>
                {n.link ? (
                  <Link href={n.link} onClick={() => !n.readAt && markRead([n.id])} className="flex items-center gap-3 px-4 py-2.5 hover:bg-panel">
                    {content}
                  </Link>
                ) : (
                  <button onClick={() => !n.readAt && markRead([n.id])} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-panel">
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
