"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  Forward,
  Info,
  MoreHorizontal,
  Pencil,
  Pin,
  Reply,
  RotateCcw,
  SmilePlus,
  Star,
  StarOff,
  Trash2,
  X,
} from "lucide-react";
import type { AttachmentDto, MessageDto } from "@/modules/messaging/application/dto";
import { ALLOWED_REACTIONS } from "@/modules/messaging/domain/message";
import { Avatar } from "@/ui/components/avatar";
import { formatBytes, formatTime } from "@/ui/lib/format";
import { RichText } from "./rich-text";
import { ViewOnceBubble } from "./view-once";
import type { PendingMessage } from "./use-thread";
import { VoicePlayer } from "./voice";
import { fileUrl, MediaViewer } from "./media-viewer";

export type MessageAction = "reply" | "edit" | "delete" | "pin" | "copy" | "forward" | "star" | "info" | { react: string };

/** Coches façon WhatsApp ; « lu » en bleu clair, lisible aussi sur la bulle colorée des messages envoyés. */
function StatusIcon({ status }: { status: MessageDto["status"] | PendingMessage["status"] }) {
  switch (status) {
    case "SENDING":
      return <Clock className="size-3.5" aria-label="En cours d'envoi" />;
    case "FAILED":
      return <AlertCircle className="size-3.5 text-danger" aria-label="Échec de l'envoi" />;
    case "SENT":
      return <Check className="size-3.5" aria-label="Envoyé" />;
    case "DELIVERED":
      return <CheckCheck className="size-3.5" aria-label="Distribué" />;
    case "READ":
      return <CheckCheck className="size-3.5 text-[#7dd3fc]" aria-label="Lu" />;
  }
}

function Attachments({ files }: { files: AttachmentDto[] }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const images = files.filter((f) => f.isImage);
  const voices = files.filter((f) => f.mimeType.startsWith("audio/"));
  const others = files.filter((f) => !f.isImage && !f.mimeType.startsWith("audio/"));
  return (
    <div className="mt-1 space-y-1.5">
      {images.length > 0 && (
        <div className={`grid gap-1.5 ${images.length > 1 ? "grid-cols-2" : ""}`}>
          {images.map((file, i) => (
            <div key={file.id} className="group/img relative overflow-hidden rounded-xl">
              <button type="button" onClick={() => setViewing(i)} className="block w-full" aria-label={`Afficher ${file.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi par l'API authentifiée */}
                <img src={fileUrl(file.id)} alt={file.name} loading="lazy" className="max-h-72 w-full object-cover" />
              </button>
              <a
                href={fileUrl(file.id, true)}
                download={file.name}
                className="absolute right-1.5 bottom-1.5 inline-flex size-8 items-center justify-center rounded-lg bg-black/55 text-white transition hover:bg-black/75 md:opacity-0 md:group-hover/img:opacity-100 md:focus-visible:opacity-100"
                aria-label={`Télécharger ${file.name}`}
                title="Télécharger"
              >
                <Download className="size-4" />
              </a>
            </div>
          ))}
        </div>
      )}
      {viewing !== null && <MediaViewer images={images} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />}
      {voices.map((file) => (
        <VoicePlayer key={file.id} src={fileUrl(file.id)} />
      ))}
      {others.map((file) => (
        <div key={file.id} className="flex items-center gap-3 rounded-xl bg-black/20 px-3 py-2.5">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
            <FileText className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{file.name}</span>
            <span className="block text-[11px] text-muted">{formatBytes(file.size)}</span>
          </span>
          {file.mimeType === "application/pdf" && (
            <a href={fileUrl(file.id)} target="_blank" rel="noopener" className="rounded-lg px-2 py-1.5 text-xs font-medium text-soft hover:bg-black/20 hover:text-ink" title="Ouvrir l'aperçu">
              Ouvrir
            </a>
          )}
          <a href={fileUrl(file.id, true)} download={file.name} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-black/20 hover:text-ink" aria-label={`Télécharger ${file.name}`} title="Télécharger">
            <Download className="size-4" />
          </a>
        </div>
      ))}
    </div>
  );
}

export function SystemMessage({ message }: { message: MessageDto }) {
  return (
    <div className="my-3 flex justify-center">
      <span className="rounded-lg bg-panel/90 px-3 py-1 text-[11px] text-muted shadow-sm">{message.body}</span>
    </div>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger = false }: { icon: typeof Copy; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button role="menuitem" className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-hover ${danger ? "text-danger" : ""}`} onClick={onClick}>
      <Icon className="size-4" /> {label}
    </button>
  );
}

export function MessageItem({
  message,
  mine,
  showAuthor,
  showAvatar,
  avatarColumn,
  tail,
  canEdit,
  canPin,
  selfUsername,
  groupLinks,
  onViewOnceOpened,
  onAction,
}: {
  message: MessageDto;
  mine: boolean;
  showAuthor: boolean;
  showAvatar: boolean;
  /** Colonne d'avatars à gauche (groupes uniquement, comme WhatsApp). */
  avatarColumn: boolean;
  /** Premier message d'une série : coin en « queue » comme dans WhatsApp. */
  tail: boolean;
  canEdit: boolean;
  canPin: boolean;
  selfUsername: string;
  groupLinks?: Record<string, string>;
  onViewOnceOpened?: () => void;
  onAction: (action: MessageAction) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [reacting, setReacting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const deleted = message.deletedAt !== null;

  // Fermeture des menus au clic extérieur.
  useEffect(() => {
    if (!menu && !reacting) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) {
        setMenu(false);
        setReacting(false);
      }
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu, reacting]);

  const act = (action: MessageAction) => {
    setMenu(false);
    setReacting(false);
    onAction(action);
  };

  const corner = tail ? (mine ? "rounded-tr-[4px]" : "rounded-tl-[4px]") : "";

  return (
    <div id={`m-${message.id}`} ref={root} className={`group flex items-end gap-2 ${mine ? "flex-row-reverse" : ""} ${tail ? "mt-3" : "mt-0.5"}`}>
      {!mine && avatarColumn && (
        <div className="w-9 shrink-0">{showAvatar && <Avatar name={message.author.name} color={message.author.avatarColor} src={message.author.avatarUrl} size="sm" />}</div>
      )}
      <div className={`flex max-w-[85%] min-w-0 flex-col md:max-w-[65%] ${mine ? "items-end" : "items-start"}`}>
        <div className={`relative flex min-w-0 items-center gap-1 ${mine ? "flex-row-reverse" : ""}`}>
          <div
            onContextMenu={(e) => {
              // Clic droit / appui long (mobile) : menu des actions.
              if (deleted) return;
              e.preventDefault();
              setMenu(true);
            }}
            className={`relative min-w-0 rounded-2xl px-3 pt-2 pb-1.5 text-sm leading-relaxed shadow-sm ${mine ? "bubble-out" : "bg-bubble-in"} ${corner} ${message.pinned ? "ring-1 ring-gold/60" : ""}`}
          >
            {showAuthor && !mine && <span className="mb-0.5 block text-xs font-semibold" style={{ color: message.author.avatarColor }}>{message.author.name}</span>}
            {message.forwarded && !deleted && (
              <span className="mb-0.5 flex items-center gap-1 text-[11px] text-muted italic">
                <Forward className="size-3" /> Transféré
              </span>
            )}
            {message.replyTo && !deleted && (
              <a href={`#m-${message.replyTo.id}`} className="mb-1.5 block rounded-lg border-l-[3px] border-brand bg-black/15 px-2.5 py-1.5 text-xs">
                <span className="block font-medium text-brand">{message.replyTo.authorName}</span>
                <span className="line-clamp-2 text-muted">{message.replyTo.deleted ? "Message supprimé" : message.replyTo.body || "Pièce jointe"}</span>
              </a>
            )}
            {deleted ? (
              <span className="flex items-center gap-1.5 text-muted italic">
                <Trash2 className="size-3.5" /> {mine ? "Vous avez supprimé ce message" : "Ce message a été supprimé"}
              </span>
            ) : (
              <>
                {message.viewOnce && <ViewOnceBubble message={message} mine={mine} onOpened={() => onViewOnceOpened?.()} />}
                {message.attachments.length > 0 && <Attachments files={message.attachments} />}
                {message.body && (
                  <span className="break-words whitespace-pre-wrap">
                    <RichText text={message.body} selfUsername={selfUsername} groupLinks={groupLinks} />
                  </span>
                )}
              </>
            )}
            {/* Métadonnées dans la bulle, alignées en bas à droite comme dans WhatsApp */}
            <span className="float-right mt-1 ml-3 flex translate-y-0.5 items-center gap-1 text-[10px] text-faint">
              {message.starred && <Star className="size-3 fill-current" aria-label="Important" />}
              {message.pinned && <Pin className="size-3" aria-label="Épinglé" />}
              {message.editedAt && !deleted && <span>modifié</span>}
              {formatTime(message.createdAt)}
              {mine && !deleted && (
                <span title={message.recipients > 1 ? `Lu par ${message.readBy}/${message.recipients}` : undefined}>
                  <StatusIcon status={message.status} />
                </span>
              )}
            </span>
          </div>

          {!deleted && (
            <div className={`flex shrink-0 items-center opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 ${menu || reacting ? "opacity-100" : ""}`}>
              <button className="icon-btn size-8" onClick={() => setReacting((r) => !r)} aria-label="Réagir">
                <SmilePlus className="size-4" />
              </button>
              <button className="icon-btn size-8" onClick={() => setMenu((m) => !m)} aria-label="Plus d'actions" aria-expanded={menu}>
                <MoreHorizontal className="size-4" />
              </button>
            </div>
          )}

          {reacting && (
            <div className={`absolute bottom-full z-20 mb-1 flex gap-0.5 rounded-full border border-line bg-elevated p-1 shadow-[var(--shadow-pop)] ${mine ? "right-0" : "left-0"}`}>
              {ALLOWED_REACTIONS.map((emoji) => (
                <button key={emoji} className="rounded-full px-1.5 py-1 text-lg transition hover:scale-125 hover:bg-hover" onClick={() => act({ react: emoji })}>
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {menu && (
            <div role="menu" className={`absolute top-full z-30 mt-1 w-52 rounded-2xl border border-line bg-elevated p-1.5 text-sm shadow-[var(--shadow-pop)] ${mine ? "right-0" : "left-0"}`}>
              <MenuItem icon={Reply} label="Répondre" onClick={() => act("reply")} />
              <MenuItem icon={SmilePlus} label="Réagir" onClick={() => (setMenu(false), setReacting(true))} />
              {message.body && <MenuItem icon={Copy} label="Copier" onClick={() => act("copy")} />}
              {!message.viewOnce && <MenuItem icon={Forward} label="Transférer" onClick={() => act("forward")} />}
              {!message.viewOnce && <MenuItem icon={message.starred ? StarOff : Star} label={message.starred ? "Retirer des importants" : "Marquer comme important"} onClick={() => act("star")} />}
              {canPin && <MenuItem icon={Pin} label={message.pinned ? "Désépingler" : "Épingler"} onClick={() => act("pin")} />}
              {mine && <MenuItem icon={Info} label="Infos du message" onClick={() => act("info")} />}
              {canEdit && <MenuItem icon={Pencil} label="Modifier" onClick={() => act("edit")} />}
              <MenuItem icon={Trash2} label="Supprimer" onClick={() => act("delete")} danger />
            </div>
          )}
        </div>

        {message.reactions.length > 0 && (
          <div className={`-mt-1.5 flex flex-wrap gap-1 px-2 ${mine ? "justify-end" : ""}`}>
            {message.reactions.map((r) => (
              <button
                key={r.emoji}
                title={r.names.join(", ")}
                onClick={() => onAction({ react: r.emoji })}
                className={`chip border py-0.5 text-xs shadow-sm ${r.mine ? "border-brand/60 bg-brand-soft" : "border-line bg-elevated"}`}
              >
                {r.emoji} {r.count > 1 && <span className="text-muted">{r.count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PendingItem({ item, onRetry, onDiscard }: { item: PendingMessage; onRetry: () => void; onDiscard: () => void }) {
  return (
    <div className="mt-0.5 flex flex-col items-end">
      <div className={`bubble-out max-w-[85%] rounded-2xl px-3 pt-2 pb-1.5 text-sm md:max-w-[65%] ${item.status === "SENDING" ? "opacity-80" : "ring-2 ring-danger/70"}`}>
        {item.body && <span className="break-words whitespace-pre-wrap">{item.body}</span>}
        {item.files.length > 0 && <p className="mt-1 text-xs text-muted">📎 {item.files.map((f) => f.name).join(", ")}</p>}
        {item.voice && <p className="text-xs text-muted">🎤 Message vocal{item.viewOnce ? " · écoute unique" : ""}</p>}
        {item.viewOnce && !item.voice && <p className="text-xs text-muted">Vue unique</p>}
        <span className="float-right mt-1 ml-3 flex items-center gap-1 text-[10px] text-faint">
          {formatTime(item.createdAt)} <StatusIcon status={item.status} />
        </span>
      </div>
      {item.status === "FAILED" && (
        <span className="mt-1 flex items-center gap-1.5 px-1 text-[10px] text-faint">
          <span className="text-danger">{item.error ?? "Échec de l'envoi"}</span>
          <button onClick={onRetry} className="inline-flex items-center gap-0.5 text-brand hover:underline">
            <RotateCcw className="size-3" /> Réessayer
          </button>
          <button onClick={onDiscard} className="inline-flex items-center gap-0.5 hover:text-ink">
            <X className="size-3" /> Annuler
          </button>
        </span>
      )}
    </div>
  );
}
