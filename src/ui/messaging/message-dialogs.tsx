"use client";

import { useMemo, useState } from "react";
import { Check, CheckCheck, Clock, Search, SendHorizontal } from "lucide-react";
import type { ConversationListItem, MessageDto, MessageInfo } from "@/modules/messaging/application/dto";
import { MAX_FORWARD_TARGETS } from "@/modules/messaging/domain/message";
import { Avatar } from "@/ui/components/avatar";
import { Alert, Skeleton, Spinner } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";
import { formatDateTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";

function preview(message: MessageDto) {
  if (message.viewOnce) return message.viewOnce.kind === "image" ? "📷 Photo à vue unique" : "🎤 Message vocal à écoute unique";
  if (message.body) return message.body;
  const file = message.attachments[0];
  if (!file) return "";
  if (file.isImage) return "📷 Image";
  return file.mimeType.startsWith("audio/") ? "🎤 Message vocal" : `📎 ${file.name}`;
}

/** Transférer un message vers 1 à 5 discussions (limite anti-diffusion, comme WhatsApp). */
export function ForwardDialog({ message, onClose, onDone }: { message: MessageDto | null; onClose: () => void; onDone: (count: number) => void }) {
  const { data } = useApi<ConversationListItem[]>(message ? "/api/conversations" : null);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((c) => !q || c.title.toLowerCase().includes(q));
  }, [data, query]);

  const close = () => {
    setSelected([]);
    setQuery("");
    setError(null);
    onClose();
  };

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_FORWARD_TARGETS ? s : [...s, id]));

  const submit = async () => {
    if (!message) return;
    setPending(true);
    setError(null);
    try {
      const { forwarded } = await api<{ forwarded: number }>(`/api/messages/${message.id}/forward`, { json: { conversationIds: selected } });
      setSelected([]);
      onDone(forwarded);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={message !== null}
      onClose={close}
      title="Transférer le message"
      footer={
        <>
          <span className="mr-auto self-center text-xs text-muted">
            {selected.length}/{MAX_FORWARD_TARGETS} discussions
          </span>
          <button className="btn-primary" disabled={selected.length === 0 || pending} onClick={submit}>
            {pending ? <Spinner className="size-4" /> : <SendHorizontal className="size-4" />} Transférer
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alert>{error}</Alert>}
        {message && <p className="line-clamp-2 rounded-xl border-l-[3px] border-brand bg-panel px-3 py-2 text-sm text-soft">{preview(message)}</p>}
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input className="input pl-9" placeholder="Rechercher une discussion…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {data === null ? (
          <Skeleton className="h-48" />
        ) : (
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {list.map((c) => {
              const active = selected.includes(c.id);
              const full = !active && selected.length >= MAX_FORWARD_TARGETS;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={full}
                    onClick={() => toggle(c.id)}
                    className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition disabled:opacity-40 ${active ? "bg-brand-gradient-soft" : "hover:bg-hover"}`}
                  >
                    <Avatar name={c.title} color={c.avatarColor} src={c.avatarUrl} size="sm" group={c.type === "GROUP"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c.title}</span>
                      <span className="block text-xs text-muted">{c.type === "GROUP" ? `${c.memberCount} membres` : "Discussion privée"}</span>
                    </span>
                    <span className={`inline-flex size-5 items-center justify-center rounded-full border ${active ? "bg-brand-gradient border-transparent text-white" : "border-line-strong"}`}>
                      {active && <Check className="size-3" strokeWidth={3} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/**
 * Suppression façon WhatsApp : « pour moi » toujours possible ;
 * « pour tout le monde » pour l'auteur (48 h) ou un administrateur du groupe.
 */
export function DeleteDialog({
  message,
  canDeleteForEveryone,
  onClose,
  onDeleteForMe,
  onDeleteForEveryone,
}: {
  message: MessageDto | null;
  canDeleteForEveryone: boolean;
  onClose: () => void;
  onDeleteForMe: () => void;
  onDeleteForEveryone: () => void;
}) {
  return (
    <Modal open={message !== null} onClose={onClose} title="Supprimer le message ?">
      <div className="space-y-2">
        <p className="mb-3 text-sm text-muted">
          « Supprimer pour moi » le retire uniquement de votre affichage. « Pour tout le monde » le remplace chez tous les participants par « Ce message a été supprimé ».
        </p>
        {canDeleteForEveryone && (
          <button className="btn-danger w-full justify-start" onClick={onDeleteForEveryone}>
            Supprimer pour tout le monde
          </button>
        )}
        <button className="btn-ghost w-full justify-start" onClick={onDeleteForMe}>
          Supprimer pour moi
        </button>
        <button className="btn w-full justify-start text-muted hover:text-ink" onClick={onClose}>
          Annuler
        </button>
      </div>
    </Modal>
  );
}

function InfoSection({ title, icon, entries }: { title: string; icon: React.ReactNode; entries: { name: string; color: string; src: string | null; at?: string }[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted">
        {icon} {title}
      </h3>
      <ul className="space-y-1">
        {entries.map((e) => (
          <li key={e.name + (e.at ?? "")} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
            <Avatar name={e.name} color={e.color} src={e.src} size="sm" />
            <span className="flex-1 truncate text-sm">{e.name}</span>
            {e.at && <span className="text-[11px] text-faint">{formatDateTime(e.at)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Infos du message : qui l'a lu, à qui il a été distribué, qui ne l'a pas encore reçu. */
export function MessageInfoDialog({ message, onClose }: { message: MessageDto | null; onClose: () => void }) {
  const { data, error } = useApi<MessageInfo>(message ? `/api/messages/${message.id}/info` : null);
  const toEntry = (u: { name: string; avatarColor: string; avatarUrl?: string | null }, at?: string) => ({ name: u.name, color: u.avatarColor, src: u.avatarUrl ?? null, at });
  return (
    <Modal open={message !== null} onClose={onClose} title="Infos du message">
      <div className="space-y-5">
        {message && (
          <div className="flex justify-end">
            <p className="bubble-out max-w-[85%] rounded-2xl rounded-tr-[4px] px-3 py-2 text-sm">{preview(message)}</p>
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        {data === null && !error ? (
          <Skeleton className="h-32" />
        ) : data ? (
          <>
            <InfoSection title="Lu par" icon={<CheckCheck className="size-3.5 text-sky" />} entries={data.read.map((r) => toEntry(r.user, r.at))} />
            <InfoSection title="Distribué à" icon={<CheckCheck className="size-3.5" />} entries={data.delivered.map((r) => toEntry(r.user, r.at))} />
            <InfoSection title="Pas encore distribué" icon={<Clock className="size-3.5" />} entries={data.pending.map((u) => toEntry(u))} />
            {data.read.length + data.delivered.length + data.pending.length === 0 && <p className="text-sm text-muted">Aucun destinataire.</p>}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
