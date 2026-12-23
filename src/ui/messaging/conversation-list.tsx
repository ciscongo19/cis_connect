"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  ChevronDown,
  MailCheck,
  MessageSquarePlus,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
  UsersRound,
} from "lucide-react";
import type { ConversationListItem } from "@/modules/messaging/application/dto";
import { Avatar } from "@/ui/components/avatar";
import { EmptyState, Skeleton } from "@/ui/components/common";
import { api } from "@/ui/lib/api";
import { formatListDate } from "@/ui/lib/format";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";
import { NewConversationDialog } from "./new-conversation-dialog";

type Filter = "all" | "unread" | "groups";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "unread", label: "Non lues" },
  { id: "groups", label: "Groupes" },
];

/** Coches du dernier message envoyé, comme dans WhatsApp. */
function LastStatus({ status }: { status: "SENT" | "DELIVERED" | "READ" }) {
  if (status === "SENT") return <Check className="size-4 shrink-0 text-muted" aria-label="Envoyé" />;
  return <CheckCheck className={`size-4 shrink-0 ${status === "READ" ? "text-brand" : "text-muted"}`} aria-label={status === "READ" ? "Lu" : "Distribué"} />;
}

export function ConversationList() {
  const { presence, viewer, refreshCounters } = useRealtime();
  const params = useParams<{ id?: string }>();
  const router = useRouter();
  const [items, setItems] = useState<ConversationListItem[] | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<"direct" | "group" | null>(null);
  const [menu, setMenu] = useState(false);
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, string>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const load = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api<ConversationListItem[]>("/api/conversations").then(setItems).catch(() => setItems((s) => s ?? []));
    }, 150);
  }, []);

  useEffect(() => load(), [load]);
  useSocketEvent("message:new", load);
  useSocketEvent("message:updated", load);
  useSocketEvent("conversation:updated", load);
  useSocketEvent("receipt:updated", load);
  useSocketEvent("typing", ({ conversationId, name, typing: isTyping }) => {
    clearTimeout(typingTimers.current[conversationId]);
    setTyping((t) => {
      const next = { ...t };
      if (isTyping) next[conversationId] = name;
      else delete next[conversationId];
      return next;
    });
    if (isTyping) {
      typingTimers.current[conversationId] = setTimeout(() => setTyping(({ [conversationId]: _gone, ...rest }) => rest), 5000);
    }
  });

  // Fermeture du menu contextuel au clic extérieur.
  useEffect(() => {
    if (!rowMenu) return;
    const close = () => setRowMenu(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [rowMenu]);

  const archivedItems = useMemo(() => (items ?? []).filter((c) => c.archived), [items]);
  const archivedUnread = archivedItems.filter((c) => c.unread > 0).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? [])
      .filter((c) => c.archived === showArchived)
      .filter((c) => !q || c.title.toLowerCase().includes(q))
      .filter((c) => (filter === "unread" ? c.unread > 0 : filter === "groups" ? c.type === "GROUP" : true))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned)); // épinglées en tête, puis ordre chronologique du serveur
  }, [items, query, filter, showArchived]);

  const canCreateGroup = viewer.permissions.includes("groups.create");

  const update = async (c: ConversationListItem, prefs: { pinned?: boolean; muted?: boolean; archived?: boolean }) => {
    setRowMenu(null);
    setItems((list) => list?.map((x) => (x.id === c.id ? { ...x, ...prefs, ...(prefs.archived ? { pinned: false } : {}) } : x)) ?? list);
    await api(`/api/conversations/${c.id}/preferences`, { method: "PATCH", json: prefs }).catch(load);
  };

  const markRead = async (c: ConversationListItem) => {
    setRowMenu(null);
    setItems((list) => list?.map((x) => (x.id === c.id ? { ...x, unread: 0 } : x)) ?? list);
    await api(`/api/conversations/${c.id}/read`, { method: "POST" }).catch(load);
    refreshCounters();
  };

  const renderItem = (c: ConversationListItem) => {
    const active = params.id === c.id;
    const last = c.lastMessage;
    const author = last ? (last.mine ? "" : c.type === "GROUP" ? `${last.authorName} : ` : "") : "";
    return (
      <li key={c.id} className="relative">
        <Link
          href={`/messages/${c.id}`}
          onContextMenu={(e) => {
            e.preventDefault();
            setRowMenu(c.id);
          }}
          className={`group flex items-center gap-3 rounded-2xl px-3 py-3 transition ${active ? "bg-brand-gradient-soft" : "hover:bg-hover/60"}`}
        >
          <Avatar name={c.title} color={c.avatarColor} src={c.avatarUrl} group={c.type === "GROUP"} presence={c.peerId ? presence[c.peerId] ?? "offline" : undefined} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className={`flex-1 truncate text-sm ${c.unread ? "font-semibold" : "font-medium"}`}>{c.title}</span>
              <span className={`shrink-0 text-[10px] ${c.unread && !c.muted ? "font-semibold text-brand" : "text-faint"}`}>
                {formatListDate(last?.createdAt ?? c.lastMessageAt)}
              </span>
            </span>
            <span className="mt-0.5 flex items-center gap-1.5">
              {typing[c.id] ? (
                <span className="flex-1 truncate text-xs font-medium text-brand">{c.type === "GROUP" ? `${typing[c.id]} écrit…` : "écrit…"}</span>
              ) : (
                <>
                  {last?.mine && <LastStatus status={last.status} />}
                  <span className={`flex-1 truncate text-xs ${c.unread ? "text-soft" : "text-faint"}`}>{last ? `${author}${last.preview}` : "Aucun message"}</span>
                </>
              )}
              {c.muted && <BellOff className="size-3.5 shrink-0 text-faint" aria-label="Sourdine" />}
              {c.pinned && <Pin className="size-3.5 shrink-0 rotate-45 text-faint" aria-label="Épinglée" />}
              {c.unread > 0 && (
                <span className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white ${c.muted ? "bg-faint" : "bg-brand-gradient"}`}>
                  {c.unread > 99 ? "99+" : c.unread}
                </span>
              )}
              <button
                type="button"
                className="-mr-1 hidden size-5 shrink-0 items-center justify-center rounded-md text-faint group-hover:inline-flex hover:text-ink"
                aria-label="Options de la discussion"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRowMenu(rowMenu === c.id ? null : c.id);
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <ChevronDown className="size-4" />
              </button>
            </span>
          </span>
        </Link>
        {rowMenu === c.id && (
          <div
            className="absolute top-12 right-3 z-30 w-56 rounded-2xl border border-line bg-elevated p-1.5 text-sm shadow-[var(--shadow-pop)]"
            onPointerDown={(e) => e.stopPropagation()}
            role="menu"
          >
            {!c.archived && (
              <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 hover:bg-hover" onClick={() => update(c, { pinned: !c.pinned })}>
                {c.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />} {c.pinned ? "Désépingler" : "Épingler la discussion"}
              </button>
            )}
            <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 hover:bg-hover" onClick={() => update(c, { archived: !c.archived })}>
              {c.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} {c.archived ? "Désarchiver" : "Archiver la discussion"}
            </button>
            <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 hover:bg-hover" onClick={() => update(c, { muted: !c.muted })}>
              {c.muted ? <Bell className="size-4" /> : <BellOff className="size-4" />} {c.muted ? "Réactiver les notifications" : "Mettre en sourdine"}
            </button>
            {c.unread > 0 && (
              <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 hover:bg-hover" onClick={() => markRead(c)}>
                <MailCheck className="size-4" /> Marquer comme lue
              </button>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 p-4 pb-3">
        {showArchived ? (
          <>
            <button className="icon-btn -ml-1" onClick={() => setShowArchived(false)} aria-label="Retour aux discussions">
              <ArrowLeft className="size-5" />
            </button>
            <h2 className="flex-1 font-semibold">Archivées</h2>
          </>
        ) : (
          <>
            <label className="relative flex-1">
              <input className="input rounded-2xl bg-panel py-3 pr-10" placeholder="Rechercher…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filtrer les conversations" />
              <Search className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-faint" />
            </label>
            <div className="relative">
              <button className="btn-primary size-12 rounded-2xl p-0" onClick={() => setMenu((m) => !m)} aria-label="Nouvelle conversation" aria-expanded={menu}>
                <Plus className="size-5" />
              </button>
              {menu && (
                <div className="absolute right-0 z-20 mt-2 w-56 rounded-2xl border border-line bg-elevated p-2 shadow-[var(--shadow-pop)]" onMouseLeave={() => setMenu(false)}>
                  <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm hover:bg-hover" onClick={() => (setDialog("direct"), setMenu(false))}>
                    <MessageSquarePlus className="size-4 text-brand" /> Nouvelle discussion
                  </button>
                  {canCreateGroup && (
                    <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm hover:bg-hover" onClick={() => (setDialog("group"), setMenu(false))}>
                      <UsersRound className="size-4 text-brand" /> Nouveau groupe
                    </button>
                  )}
                  <Link href="/messages/importants" onClick={() => setMenu(false)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm hover:bg-hover">
                    <Star className="size-4 text-amber" /> Messages importants
                  </Link>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {!showArchived && (
        <div className="flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none]" role="tablist" aria-label="Filtres">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${filter === f.id ? "bg-brand-gradient text-white" : "bg-panel text-muted hover:text-ink"}`}
            >
              {f.label}
            </button>
          ))}
          <Link href="/messages/importants" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-panel px-3.5 py-1.5 text-xs font-medium text-muted hover:text-ink">
            <Star className="size-3" /> Importants
          </Link>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {!showArchived && archivedItems.length > 0 && (
          <button onClick={() => setShowArchived(true)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-hover/60">
            <span className="inline-flex size-11 items-center justify-center text-brand">
              <Archive className="size-5" />
            </span>
            <span className="flex-1 text-sm font-medium">Archivées</span>
            <span className={`text-xs ${archivedUnread ? "font-semibold text-brand" : "text-faint"}`}>{archivedUnread || archivedItems.length}</span>
          </button>
        )}

        {items === null ? (
          <div className="space-y-2 px-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          showArchived ? (
            <EmptyState icon={Archive} title="Aucune discussion archivée" text="Archivez une discussion depuis son menu pour l'y ranger." />
          ) : filter === "unread" ? (
            <EmptyState icon={CheckCheck} title="Tout est lu" text="Aucune discussion avec des messages non lus." />
          ) : (
            <EmptyState
              icon={MessageSquarePlus}
              title="Aucune conversation"
              text="Démarrez une discussion avec un membre de vos groupes."
              action={<button className="btn-primary" onClick={() => setDialog("direct")}>Nouvelle discussion</button>}
            />
          )
        ) : (
          <ul>{visible.map(renderItem)}</ul>
        )}
        {showArchived && <p className="px-4 pt-4 text-center text-[11px] text-faint">Les discussions archivées restent rangées lorsque vous êtes en sourdine ; sinon, un nouveau message les fait revenir.</p>}
      </div>

      <NewConversationDialog
        mode={dialog}
        onClose={() => setDialog(null)}
        onCreated={(id) => {
          setDialog(null);
          load();
          router.push(`/messages/${id}`);
        }}
      />
    </div>
  );
}
