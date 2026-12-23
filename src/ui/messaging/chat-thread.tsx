"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BellOff, ChevronDown, Info, Lock, MessageSquareOff, Phone, Pin, Video } from "lucide-react";
import type { ConversationListItem, MessageDto } from "@/modules/messaging/application/dto";
import { ALL_MEMBERS_MENTION, DELETE_FOR_EVERYONE_WINDOW_MS, groupMentionToken } from "@/modules/messaging/domain/message";
import { Avatar, presenceLabel } from "@/ui/components/avatar";
import { Alert, EmptyState, Skeleton, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";
import { copyText } from "@/ui/lib/clipboard";
import { useApi } from "@/ui/lib/use-api";
import { formatDateTime, formatDaySeparator, formatLastSeen, sameDay } from "@/ui/lib/format";
import { useCall, useConversationCall } from "@/ui/calls/call-provider";
import { useRealtime } from "@/ui/realtime/realtime-provider";
import { Composer, type MentionOption } from "./composer";
import { InfoPanel } from "./info-panel";
import { DeleteDialog, ForwardDialog, MessageInfoDialog } from "./message-dialogs";
import { MessageItem, PendingItem, SystemMessage, type MessageAction } from "./message-item";
import { useThread } from "./use-thread";

const EDIT_WINDOW_MS = 15 * 60_000;
const GROUP_GAP_MS = 5 * 60_000;

export function ChatThread({ conversationId }: { conversationId: string }) {
  const { viewer, presence } = useRealtime();
  const thread = useThread(conversationId);
  const calls = useCall();
  const ongoingCall = useConversationCall(conversationId);
  const { detail, messages, pending, unreadMarker } = thread;
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  const [editing, setEditing] = useState<MessageDto | null>(null);
  const [forwarding, setForwarding] = useState<MessageDto | null>(null);
  const [deleting, setDeleting] = useState<MessageDto | null>(null);
  const [infoFor, setInfoFor] = useState<MessageDto | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const previousHeight = useRef<number | null>(null);
  const initialScrollDone = useRef(false);
  const lastCount = useRef(0);
  const { data: conversations } = useApi<ConversationListItem[]>("/api/conversations");

  // Mentions : les groupes de l'utilisateur sont cliquables et, avec les membres, proposés après @.
  const groups = useMemo(() => (conversations ?? []).filter((c) => c.type === "GROUP"), [conversations]);
  const groupLinks = useMemo(() => Object.fromEntries(groups.map((g) => [groupMentionToken(g.title), g.id])), [groups]);
  const mentions = useMemo<MentionOption[]>(
    () => [
      ...(detail?.type === "GROUP" ? [{ token: ALL_MEMBERS_MENTION, label: "Tous les membres", hint: "Tout le groupe" }] : []),
      ...(detail?.members ?? []).filter((m) => m.id !== viewer.id).map((m) => ({ token: m.username, label: m.name, hint: `@${m.username}` })),
      ...groups.map((g) => ({ token: groupMentionToken(g.title), label: g.title, hint: "Groupe" })),
    ],
    [detail, groups, viewer.id],
  );

  // Horloge rafraîchie chaque minute : fenêtres de modification / suppression des messages.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Défilement : à l'ouverture, sur le séparateur des non-lus ; ensuite reste en bas si l'utilisateur y était.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || thread.loading) return;
    if (!initialScrollDone.current) {
      initialScrollDone.current = true;
      const marker = unreadMarker && el.querySelector<HTMLElement>("[data-unread-marker]");
      if (marker) {
        el.scrollTop = marker.offsetTop - 80;
        stickToBottom.current = false;
        return;
      }
      el.scrollTop = el.scrollHeight;
      return;
    }
    if (previousHeight.current !== null) {
      el.scrollTop = el.scrollHeight - previousHeight.current;
      previousHeight.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, pending, thread.typingNames.length, thread.loading, unreadMarker]);

  // Nouveaux messages reçus pendant que l'utilisateur lit plus haut : compteur sur le bouton ⬇.
  useEffect(() => {
    const added = messages.length - lastCount.current;
    lastCount.current = messages.length;
    if (added > 0 && added < 10 && !stickToBottom.current && messages.at(-1)?.author.id !== viewer.id) {
      setNewBelow((n) => n + added);
    }
  }, [messages, viewer.id]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    stickToBottom.current = bottom;
    setAtBottom(bottom);
    if (bottom) setNewBelow(0);
    if (el.scrollTop < 80 && thread.hasMore && !thread.loadingOlder) {
      previousHeight.current = el.scrollHeight;
      void thread.loadOlder();
    }
  };

  const scrollToBottom = () => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    stickToBottom.current = true;
    setNewBelow(0);
  };

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 3000);
  };

  const handleAction = async (message: MessageDto, action: MessageAction) => {
    setActionError(null);
    try {
      if (action === "reply") return (setEditing(null), setReplyTo(message));
      if (action === "edit") return (setReplyTo(null), setEditing(message));
      if (action === "copy") return void copyText(message.body).then((copied) => copied && flash("Message copié"));
      if (action === "forward") return setForwarding(message);
      if (action === "info") return setInfoFor(message);
      if (action === "delete") return setDeleting(message);
      if (action === "star") {
        thread.replaceMessage(await api<MessageDto>(`/api/messages/${message.id}/star`, { json: { starred: !message.starred } }));
        return flash(message.starred ? "Retiré des messages importants" : "Ajouté aux messages importants ⭐");
      }
      if (action === "pin") return thread.replaceMessage(await api<MessageDto>(`/api/messages/${message.id}/pin`, { method: "POST" }));
      thread.replaceMessage(await api<MessageDto>(`/api/messages/${message.id}/reactions`, { json: { emoji: action.react } }));
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  const deleteForEveryone = async () => {
    const target = deleting;
    setDeleting(null);
    if (!target) return;
    try {
      thread.replaceMessage(await api<MessageDto>(`/api/messages/${target.id}`, { method: "DELETE" }));
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  const deleteForMe = async () => {
    const target = deleting;
    setDeleting(null);
    if (!target) return;
    try {
      await api("/api/messages/hide", { json: { messageIds: [target.id] } });
      thread.removeMessages([target.id]);
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  if (thread.error) {
    return (
      <div className="flex h-full flex-col">
        <div className="p-3 md:hidden">
          <Link href="/messages" className="icon-btn" aria-label="Retour">
            <ArrowLeft className="size-5" />
          </Link>
        </div>
        <EmptyState icon={MessageSquareOff} title="Conversation indisponible" text={thread.error} action={<Link href="/messages" className="btn-ghost">Retour aux messages</Link>} />
      </div>
    );
  }

  const isGroup = detail?.type === "GROUP";
  const canCall = viewer.permissions.includes("calls.start");
  const canMessage = viewer.permissions.includes("messages.send");
  const peerStatus = detail?.peer ? presence[detail.peer.id] ?? "offline" : undefined;
  const pinnedCount = messages.filter((m) => m.pinned).length;
  const subtitle =
    thread.typingNames.length > 0 ? null : isGroup ? `${detail?.members.length ?? 0} membres` : peerStatus === "online" ? "en ligne" : peerStatus === "offline" && detail?.peer?.lastSeenAt ? formatLastSeen(detail.peer.lastSeenAt) : presenceLabel(peerStatus);

  const canDeleteForEveryone = (m: MessageDto) =>
    m.deletedAt === null && ((m.author.id === viewer.id && now - Date.parse(m.createdAt) < DELETE_FOR_EVERYONE_WINDOW_MS) || Boolean(detail?.canManage));

  return (
    <div className="flex h-full min-w-0">
      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="pt-safe flex items-center gap-3 border-b border-line bg-surface/80 px-3 py-3 backdrop-blur md:px-5">
          <Link href="/messages" className="icon-btn -ml-1 md:hidden" aria-label="Retour aux conversations">
            <ArrowLeft className="size-5" />
          </Link>
          {detail ? (
            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setInfoOpen(true)}>
              <Avatar name={detail.title} color={detail.avatarColor} src={detail.avatarUrl} group={isGroup} presence={peerStatus} />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 truncate font-semibold">
                  {detail.title}
                  {detail.muted && <BellOff className="size-3.5 text-faint" />}
                </span>
                <span className="block truncate text-xs text-muted">
                  {thread.typingNames.length > 0 ? (
                    <span className="font-medium text-brand">{isGroup ? `${thread.typingNames.join(", ")} écrit…` : "écrit…"}</span>
                  ) : (
                    <span className={peerStatus === "online" ? "text-success" : ""}>{subtitle}</span>
                  )}
                </span>
              </span>
            </button>
          ) : (
            <div className="flex flex-1 items-center gap-3">
              <Skeleton className="size-11" />
              <Skeleton className="h-4 w-40" />
            </div>
          )}
          {pinnedCount > 0 && (
            <button className="chip bg-gold/15 text-gold" onClick={() => setInfoOpen(true)} title="Messages épinglés">
              <Pin className="size-3" /> {pinnedCount}
            </button>
          )}
          {detail?.canSend && canCall && !ongoingCall && (
            <div className="flex items-center gap-1 rounded-2xl bg-brand-soft p-1" role="group" aria-label="Appeler">
              <button
                className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-brand transition hover:bg-brand hover:text-white disabled:opacity-50"
                onClick={() => void calls.startCall(conversationId, false)}
                disabled={calls.busy}
                aria-label="Appel vocal"
                title="Appel vocal"
              >
                <Phone className="size-[18px]" /> <span className="hidden xl:inline">Appel</span>
              </button>
              <button
                className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-brand transition hover:bg-brand hover:text-white disabled:opacity-50"
                onClick={() => void calls.startCall(conversationId, true)}
                disabled={calls.busy}
                aria-label="Appel vidéo"
                title="Appel vidéo"
              >
                <Video className="size-[18px]" /> <span className="hidden xl:inline">Vidéo</span>
              </button>
            </div>
          )}
          <button className={`icon-btn ${infoOpen ? "bg-hover text-ink" : ""}`} onClick={() => setInfoOpen((o) => !o)} aria-label="Informations de la conversation">
            <Info className="size-5" />
          </button>
        </header>

        {ongoingCall && calls.call?.callId !== ongoingCall.callId && (
          <div className="flex items-center gap-3 border-b border-line bg-success/10 px-4 py-2.5 text-sm">
            <span className="relative flex size-2.5">
              <span className="absolute inset-0 animate-ping rounded-full bg-success/70" aria-hidden />
              <span className="relative size-2.5 rounded-full bg-success" />
            </span>
            <span className="min-w-0 flex-1 truncate">
              {ongoingCall.video ? "Appel vidéo" : "Appel vocal"} en cours · {ongoingCall.participants} participant{ongoingCall.participants > 1 ? "s" : ""}
            </span>
            <button className="btn bg-success py-1.5 text-xs text-white hover:bg-success/85" onClick={() => void calls.joinCall(ongoingCall)} disabled={calls.busy}>
              {ongoingCall.video ? <Video className="size-3.5" /> : <Phone className="size-3.5" />} Rejoindre
            </button>
          </div>
        )}
        <div ref={scroller} onScroll={onScroll} className="chat-wallpaper flex-1 overflow-y-auto px-3 py-4 md:px-[6%]" role="log" aria-live="polite" aria-label="Messages">
          {thread.loading ? (
            <div className="space-y-4">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className={`h-14 ${i % 2 ? "ml-auto w-1/2" : "w-2/3"}`} />
              ))}
            </div>
          ) : (
            <>
              {thread.loadingOlder && (
                <div className="flex justify-center py-2 text-muted">
                  <Spinner className="size-4" />
                </div>
              )}
              {!thread.hasMore && messages.length > 0 && (
                <p className="mx-auto mb-4 w-fit max-w-sm rounded-lg bg-amber/10 px-3 py-1.5 text-center text-[11px] text-amber">
                  🔒 Messages réservés aux membres de cette discussion, hébergés par CIS.
                </p>
              )}
              {!thread.hasMore && detail?.historyLimited && (
                <p className="mx-auto mb-4 w-fit max-w-sm rounded-lg bg-panel/90 px-3 py-1.5 text-center text-[11px] text-muted shadow-sm">
                  Vous voyez les messages échangés depuis votre arrivée dans le groupe, le {formatDateTime(detail.joinedAt)}.
                </p>
              )}
              {messages.length === 0 && pending.length === 0 && <p className="py-16 text-center text-sm text-muted">Aucun message. Écrivez le premier !</p>}
              {messages.map((message, i) => {
                const previous = messages[i - 1];
                const newDay = !previous || !sameDay(previous.createdAt, message.createdAt);
                const mine = message.author.id === viewer.id;
                const continues = (other?: MessageDto) =>
                  other && other.kind !== "SYSTEM" && other.author.id === message.author.id && Math.abs(Date.parse(other.createdAt) - Date.parse(message.createdAt)) < GROUP_GAP_MS && sameDay(other.createdAt, message.createdAt);
                const firstOfRun = newDay || !continues(previous) || message.id === unreadMarker?.firstId;
                const next = messages[i + 1];
                return (
                  <Fragment key={message.id}>
                    {newDay && (
                      <div className="sticky top-1 z-10 my-3 flex justify-center">
                        <span className="rounded-lg bg-elevated/95 px-3 py-1 text-[11px] font-medium text-muted shadow-sm">{formatDaySeparator(message.createdAt)}</span>
                      </div>
                    )}
                    {message.id === unreadMarker?.firstId && (
                      <div data-unread-marker className="my-3 flex justify-center">
                        <span className="rounded-full bg-brand-gradient-soft px-4 py-1 text-[11px] font-semibold text-brand ring-1 ring-brand/30">
                          {unreadMarker.count} message{unreadMarker.count > 1 ? "s" : ""} non lu{unreadMarker.count > 1 ? "s" : ""}
                        </span>
                      </div>
                    )}
                    {message.kind === "SYSTEM" ? (
                      <SystemMessage message={message} />
                    ) : (
                      <MessageItem
                        message={message}
                        mine={mine}
                        tail={firstOfRun}
                        avatarColumn={isGroup}
                        showAuthor={isGroup && !mine && firstOfRun}
                        showAvatar={isGroup && !mine && (!next || next.author.id !== message.author.id || next.kind === "SYSTEM" || !sameDay(next.createdAt, message.createdAt))}
                        canEdit={mine && message.kind === "TEXT" && now - Date.parse(message.createdAt) < EDIT_WINDOW_MS}
                        canPin={!isGroup || mine || Boolean(detail?.canManage)}
                        selfUsername={viewer.username}
                        groupLinks={groupLinks}
                        onViewOnceOpened={() => message.viewOnce && thread.replaceMessage({ ...message, viewOnce: { ...message.viewOnce, opened: true } })}
                        onAction={(action) => handleAction(message, action)}
                      />
                    )}
                  </Fragment>
                );
              })}
              {pending.map((item) => (
                <PendingItem key={item.tempId} item={item} onRetry={() => thread.retry(item.tempId)} onDiscard={() => thread.discard(item.tempId)} />
              ))}
              {thread.typingNames.length > 0 && (
                <div className="mt-3 inline-flex items-center gap-1 rounded-2xl rounded-tl-[4px] bg-bubble-in px-4 py-3 shadow-sm" aria-label="En train d'écrire">
                  <span className="typing-dot size-1.5 rounded-full bg-muted" />
                  <span className="typing-dot size-1.5 rounded-full bg-muted" />
                  <span className="typing-dot size-1.5 rounded-full bg-muted" />
                </div>
              )}
            </>
          )}
        </div>

        {!atBottom && (
          <button
            onClick={scrollToBottom}
            className="absolute right-5 bottom-28 z-20 inline-flex size-11 items-center justify-center rounded-full bg-elevated text-muted shadow-[var(--shadow-pop)] ring-1 ring-line transition hover:text-ink"
            aria-label={newBelow > 0 ? `${newBelow} nouveaux messages, descendre` : "Descendre en bas de la discussion"}
          >
            <ChevronDown className="size-5" />
            {newBelow > 0 && (
              <span className="bg-brand-gradient absolute -top-1.5 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white">
                {newBelow}
              </span>
            )}
          </button>
        )}

        {notice && (
          <div className="pointer-events-none absolute inset-x-0 bottom-28 z-20 flex justify-center">
            <span className="rounded-full bg-elevated px-4 py-2 text-xs shadow-[var(--shadow-pop)] ring-1 ring-line">{notice}</span>
          </div>
        )}

        {actionError && (
          <div className="px-4 pb-2">
            <Alert>{actionError}</Alert>
          </div>
        )}
        {!canMessage ? (
          <p className="pb-safe flex items-center justify-center gap-2 border-t border-line bg-surface px-4 py-4 text-center text-sm text-muted">
            <Lock className="size-4 shrink-0" /> Votre compte n&apos;a pas l&apos;autorisation d&apos;envoyer des messages.
          </p>
        ) : detail && !detail.canSend ? (
          <p className="pb-safe flex items-center justify-center gap-2 border-t border-line bg-surface px-4 py-4 text-center text-sm text-muted">
            <Lock className="size-4 shrink-0" /> Seuls les administrateurs de ce groupe peuvent envoyer des messages.
          </p>
        ) : (
        <Composer
          replyTo={replyTo}
          editing={editing}
          disabled={!detail}
          mentions={mentions}
          canAttach={viewer.permissions.includes("files.send")}
          onCancel={() => (setReplyTo(null), setEditing(null))}
          onTyping={thread.emitTyping}
          onSend={(body, files, viewOnce) => {
            stickToBottom.current = true;
            thread.send(body, files, replyTo, undefined, viewOnce);
            setReplyTo(null);
          }}
          onSendVoice={(file, viewOnce) => {
            stickToBottom.current = true;
            thread.send("", [], replyTo, file, viewOnce);
            setReplyTo(null);
          }}
          onEdit={async (body) => {
            const target = editing;
            setEditing(null);
            if (!target) return;
            try {
              thread.replaceMessage(await api<MessageDto>(`/api/messages/${target.id}`, { method: "PATCH", json: { body } }));
            } catch (e) {
              setActionError(errorMessage(e));
            }
          }}
        />
        )}
      </section>

      {infoOpen && detail && (
        <div className="fixed inset-0 z-40 bg-surface xl:static xl:z-auto">
          <InfoPanel detail={detail} onClose={() => setInfoOpen(false)} onChanged={thread.reloadDetail} />
        </div>
      )}

      <ForwardDialog
        message={forwarding}
        onClose={() => setForwarding(null)}
        onDone={(count) => {
          setForwarding(null);
          flash(count > 1 ? `Message transféré dans ${count} discussions` : "Message transféré");
        }}
      />
      <DeleteDialog
        message={deleting}
        canDeleteForEveryone={deleting ? canDeleteForEveryone(deleting) : false}
        onClose={() => setDeleting(null)}
        onDeleteForMe={deleteForMe}
        onDeleteForEveryone={deleteForEveryone}
      />
      <MessageInfoDialog message={infoFor} onClose={() => setInfoFor(null)} />
    </div>
  );
}
