"use client";

import Link from "next/link";
import { ArrowLeft, Star, StarOff } from "lucide-react";
import type { MessageDto, StarredMessage } from "@/modules/messaging/application/dto";
import { Avatar } from "@/ui/components/avatar";
import { EmptyState, Skeleton } from "@/ui/components/common";
import { api } from "@/ui/lib/api";
import { formatDateTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useViewer } from "@/ui/realtime/realtime-provider";
import { RichText } from "./rich-text";

function preview(message: MessageDto) {
  if (message.body) return null;
  const file = message.attachments[0];
  if (!file) return "";
  if (file.isImage) return "📷 Image";
  return file.mimeType.startsWith("audio/") ? "🎤 Message vocal" : `📎 ${file.name}`;
}

/** Messages importants (⭐), toutes discussions confondues, comme dans WhatsApp. */
export function StarredView() {
  const viewer = useViewer();
  const { data, reload } = useApi<StarredMessage[]>("/api/messages/starred");

  const unstar = async (id: string) => {
    await api(`/api/messages/${id}/star`, { json: { starred: false } }).catch(() => {});
    reload();
  };

  return (
    <div className="flex h-full flex-col">
      <header className="pt-safe flex items-center gap-3 border-b border-line px-3 py-4 md:px-5">
        <Link href="/messages" className="icon-btn -ml-1 md:hidden" aria-label="Retour aux conversations">
          <ArrowLeft className="size-5" />
        </Link>
        <span className="bg-brand-gradient inline-flex size-10 items-center justify-center rounded-xl text-white">
          <Star className="size-5 fill-current" />
        </span>
        <div>
          <h2 className="font-semibold">Messages importants</h2>
          <p className="text-xs text-muted">Visibles par vous seul · {data?.length ?? 0} message{(data?.length ?? 0) > 1 ? "s" : ""}</p>
        </div>
      </header>
      <div className="chat-wallpaper flex-1 overflow-y-auto px-3 py-4 md:px-6">
        {data === null ? (
          <Skeleton className="h-40" />
        ) : data.length === 0 ? (
          <EmptyState icon={Star} title="Aucun message important" text="Dans une discussion, ouvrez le menu d'un message et choisissez « Marquer comme important » pour le retrouver ici." />
        ) : (
          <ul className="space-y-3">
            {data.map((m) => {
              const mine = m.author.id === viewer.id;
              return (
                <li key={m.id} className="rounded-2xl bg-surface/95 p-3 shadow-sm ring-1 ring-line">
                  <div className="mb-2 flex items-center gap-2 text-xs">
                    <Avatar name={m.author.name} color={m.author.avatarColor} src={m.author.avatarUrl} size="xs" />
                    <span className="font-medium">{mine ? "Vous" : m.author.name}</span>
                    <span className="text-faint">▸ {m.conversationTitle}</span>
                    <span className="ml-auto text-faint">{formatDateTime(m.createdAt)}</span>
                  </div>
                  <Link href={`/messages/${m.conversationId}#m-${m.id}`} className={`block w-fit max-w-full rounded-2xl px-3 py-2 text-sm ${mine ? "bubble-out ml-auto" : "bg-bubble-in"}`}>
                    <span className="break-words whitespace-pre-wrap">{preview(m) ?? <RichText text={m.body} selfUsername={viewer.username} />}</span>
                  </Link>
                  <div className="mt-2 flex justify-end">
                    <button className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink" onClick={() => unstar(m.id)}>
                      <StarOff className="size-3.5" /> Retirer
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
