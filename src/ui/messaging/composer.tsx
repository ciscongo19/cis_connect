"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Mic, Paperclip, Pencil, Reply, SendHorizontal, Sticker, Trash2, X } from "lucide-react";
import type { MessageDto } from "@/modules/messaging/application/dto";
import { formatBytes } from "@/ui/lib/format";
import { MAX_VOICE_SECONDS, formatClock, useVoiceRecorder } from "./voice";
import { ViewOnceMark } from "./view-once";

/** Personne, groupe ou « tous » proposé après la saisie de @. */
export interface MentionOption {
  token: string;
  label: string;
  hint: string;
}

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const MENTION_AT_CARET = /(?:^|\s)@([\p{L}\p{N}.]*)$/u;
const MAX_MENTION_OPTIONS = 6;

const QUICK_EMOJIS = ["😀", "😂", "😊", "😍", "🤔", "😮", "😢", "🙏", "👍", "👏", "🎉", "✅", "🔥", "💡", "📌", "⚠️"];
const MAX_FILES = 10;
const BAR_BUTTON = "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink transition hover:bg-hover disabled:opacity-50";

export function Composer({
  replyTo,
  editing,
  onCancel,
  onSend,
  onSendVoice,
  onEdit,
  onTyping,
  disabled,
  canAttach = true,
  mentions = [],
}: {
  replyTo: MessageDto | null;
  editing: MessageDto | null;
  onCancel: () => void;
  onSend: (body: string, files: File[], viewOnce: boolean) => void;
  onSendVoice: (file: File, viewOnce: boolean) => void;
  onEdit: (body: string) => void;
  onTyping: (typing: boolean) => void;
  disabled?: boolean;
  /** Permission files.send : pièces jointes et messages vocaux. */
  canAttach?: boolean;
  mentions?: MentionOption[];
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [emoji, setEmoji] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [viewOnce, setViewOnce] = useState(false);
  const [voiceOnce, setVoiceOnce] = useState(false);
  const [caret, setCaret] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionsClosed, setMentionsClosed] = useState(false);
  const recorder = useVoiceRecorder((file) => {
    onSendVoice(file, voiceOnce);
    setVoiceOnce(false);
  });
  const recording = recorder.state.status === "recording";
  const typingState = useRef<{ active: boolean; timer?: ReturnType<typeof setTimeout> }>({ active: false });

  // Ajuste le texte quand on entre/sort du mode édition (pattern « état dérivé d'une prop »).
  const [editedId, setEditedId] = useState<string | null>(null);
  if ((editing?.id ?? null) !== editedId) {
    setEditedId(editing?.id ?? null);
    setText(editing ? editing.body : "");
  }

  useEffect(() => {
    if (editing || replyTo) textarea.current?.focus();
  }, [editing, replyTo]);

  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const stopTyping = () => {
    clearTimeout(typingState.current.timer);
    if (typingState.current.active) {
      typingState.current.active = false;
      onTyping(false);
    }
  };

  // Vue unique : une seule photo, sans légende.
  const viewOnceAllowed = !editing && files.length === 1 && files[0].type.startsWith("image/");
  const sendingViewOnce = viewOnce && viewOnceAllowed;

  const mentionMatch = mentionsClosed || sendingViewOnce ? null : MENTION_AT_CARET.exec(text.slice(0, caret));
  const mentionQuery = mentionMatch ? fold(mentionMatch[1]) : null;
  const mentionOptions = useMemo(
    () =>
      mentionQuery === null
        ? []
        : mentions.filter((m) => fold(m.token).includes(mentionQuery) || fold(m.label).includes(mentionQuery)).slice(0, MAX_MENTION_OPTIONS),
    [mentions, mentionQuery],
  );
  const activeMention = Math.min(mentionIndex, Math.max(0, mentionOptions.length - 1));

  const insertMention = (option: MentionOption) => {
    const before = text.slice(0, caret).replace(/@[\p{L}\p{N}.]*$/u, `@${option.token} `);
    setText(before + text.slice(caret));
    setCaret(before.length);
    setMentionIndex(0);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(before.length, before.length);
    });
  };

  const handleMentionKeys = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (mentionOptions.length === 0) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      setMentionIndex((activeMention + (e.key === "ArrowDown" ? 1 : mentionOptions.length - 1)) % mentionOptions.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      insertMention(mentionOptions[activeMention]);
    } else if (e.key === "Escape") {
      setMentionsClosed(true);
    } else {
      return false;
    }
    e.preventDefault();
    return true;
  };

  const handleChange = (value: string, position: number) => {
    setText(value);
    setCaret(position);
    setMentionIndex(0);
    setMentionsClosed(false);
    if (editing) return;
    if (!typingState.current.active && value) {
      typingState.current.active = true;
      onTyping(true);
    }
    clearTimeout(typingState.current.timer);
    typingState.current.timer = setTimeout(stopTyping, 3000);
  };

  const submit = () => {
    const body = text.trim();
    if (editing) {
      if (body) onEdit(body);
    } else {
      if (!body && files.length === 0) return;
      onSend(sendingViewOnce ? "" : body, files, sendingViewOnce);
      setFiles([]);
      setViewOnce(false);
    }
    setText("");
    stopTyping();
  };

  const addFiles = (list: FileList | null) => {
    if (!list || !canAttach) return;
    setFiles((current) => [...current, ...Array.from(list)].slice(0, MAX_FILES));
  };

  const banner = editing ? { icon: Pencil, title: "Modification du message", text: editing.body } : replyTo ? { icon: Reply, title: `Réponse à ${replyTo.author.name}`, text: replyTo.body || "Pièce jointe" } : null;

  return (
    <div
      className="pb-safe bg-canvas px-3 pt-2 md:px-5"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!editing) addFiles(e.dataTransfer.files);
      }}
    >
      {banner && (
        <div className="mb-2 flex items-center gap-3 rounded-xl bg-panel px-3 py-2">
          <banner.icon className="size-4 shrink-0 text-brand" />
          <div className="min-w-0 flex-1 text-xs">
            <p className="font-medium text-brand">{banner.title}</p>
            <p className="truncate text-muted">{banner.text}</p>
          </div>
          <button className="icon-btn size-7" onClick={() => (onCancel(), setText(""))} aria-label="Annuler">
            <X className="size-4" />
          </button>
        </div>
      )}
      {recorder.state.status === "error" && (
        <div className="mb-2 flex items-center gap-3 rounded-xl bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">
          <Mic className="size-4 shrink-0" />
          <p className="flex-1">{recorder.state.message}</p>
          <button className="icon-btn size-7" onClick={recorder.dismissError} aria-label="Fermer">
            <X className="size-4" />
          </button>
        </div>
      )}
      {recorder.state.status === "recording" && (
        <div className="flex items-center gap-3 rounded-full bg-surface px-2 py-1 shadow-sm" role="status">
          <button className="icon-btn size-9 hover:text-danger" onClick={() => recorder.stop(false)} aria-label="Annuler l'enregistrement">
            <Trash2 className="size-[18px]" />
          </button>
          <span className="size-2.5 animate-pulse rounded-full bg-danger" aria-hidden />
          <span className="text-sm tabular-nums">{formatClock(recorder.state.seconds)}</span>
          <span className="hidden flex-1 text-xs text-muted sm:block">Enregistrement en cours · {formatClock(MAX_VOICE_SECONDS)} maximum</span>
          <span className="flex-1 sm:hidden" />
          <button
            type="button"
            onClick={() => setVoiceOnce((v) => !v)}
            aria-pressed={voiceOnce}
            title="Écoute unique"
            aria-label="Écoute unique"
            className={`inline-flex size-9 items-center justify-center rounded-full ${voiceOnce ? "bg-brand-soft" : "hover:bg-hover"}`}
          >
            <ViewOnceMark active={voiceOnce} />
          </button>
          <button className="btn-primary px-4 py-2" onClick={() => recorder.stop(true)}>
            <SendHorizontal className="size-4" />
            <span className="hidden sm:inline">Envoyer</span>
          </button>
        </div>
      )}
      {files.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex max-w-56 items-center gap-2 rounded-xl bg-panel py-1.5 pr-1.5 pl-3 text-xs">
              <span className="truncate">{file.name}</span>
              <span className="shrink-0 text-faint">{formatBytes(file.size)}</span>
              <button className="rounded-lg p-1 text-faint hover:bg-hover hover:text-ink" onClick={() => setFiles((f) => f.filter((_, j) => j !== i))} aria-label={`Retirer ${file.name}`}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {viewOnceAllowed && (
        <button
          type="button"
          onClick={() => setViewOnce((v) => !v)}
          aria-pressed={viewOnce}
          className={`mb-2 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs ${viewOnce ? "bg-brand-soft font-medium text-brand" : "bg-panel text-muted"}`}
        >
          <ViewOnceMark active={viewOnce} />
          {viewOnce ? "Vue unique activée : la photo ne pourra être vue qu'une fois, sans légende" : "Activer la vue unique"}
        </button>
      )}
      {/* Barre de saisie en une ligne : pièces jointes et emoji à gauche, micro ou envoi à droite. */}
      <div className={`relative flex items-end gap-0.5 rounded-[1.625rem] bg-surface p-1 shadow-sm ${recording ? "hidden" : ""}`}>
        {mentionOptions.length > 0 && (
          <ul className="absolute inset-x-2 bottom-full z-20 mb-2 max-h-64 overflow-y-auto rounded-2xl border border-line bg-elevated p-1.5 shadow-[var(--shadow-pop)]" role="listbox" aria-label="Mentionner">
            {mentionOptions.map((option, i) => (
              <li key={option.token} role="option" aria-selected={i === activeMention}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertMention(option)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-sm ${i === activeMention ? "bg-hover" : "hover:bg-hover"}`}
                >
                  <span className="min-w-0 truncate font-medium">{option.label}</span>
                  <span className="shrink-0 text-xs text-muted">{option.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!editing && canAttach && (
          <button type="button" className={BAR_BUTTON} onClick={() => fileInput.current?.click()} aria-label="Joindre un fichier ou une image" title="Joindre un fichier ou une image" disabled={disabled}>
            <Paperclip className="size-5" />
          </button>
        )}
        <button type="button" className={BAR_BUTTON} onClick={() => setEmoji((v) => !v)} aria-label="Insérer un emoji" title="Insérer un emoji" aria-expanded={emoji} disabled={disabled}>
          <Sticker className="size-5" />
        </button>
        {emoji && (
          <div className="absolute bottom-full left-2 z-20 mb-2 grid grid-cols-8 gap-0.5 rounded-2xl border border-line bg-elevated p-2 shadow-[var(--shadow-pop)]">
            {QUICK_EMOJIS.map((e) => (
              <button key={e} type="button" className="rounded-lg p-1.5 text-lg hover:bg-hover" onClick={() => (setText((t) => t + e), setEmoji(false), textarea.current?.focus())}>
                {e}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={textarea}
          rows={1}
          value={sendingViewOnce ? "" : text}
          disabled={disabled || sendingViewOnce}
          onChange={(e) => handleChange(e.target.value, e.target.selectionStart)}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onBlur={stopTyping}
          onKeyDown={(e) => {
            if (handleMentionKeys(e)) return;
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
              e.preventDefault();
              submit();
            }
            if (e.key === "Escape" && (editing || replyTo)) onCancel();
          }}
          placeholder={disabled ? "Chargement de la conversation…" : sendingViewOnce ? "Pas de légende en vue unique" : "Écrivez un message"}
          className="block max-h-44 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-sm placeholder:text-muted focus:outline-none"
          aria-label="Message"
          maxLength={4000}
        />
        {!editing && canAttach && !text.trim() && files.length === 0 ? (
          <button type="button" className={BAR_BUTTON} onClick={() => void recorder.start()} disabled={disabled} aria-label="Enregistrer un message vocal" title="Message vocal">
            <Mic className="size-5" />
          </button>
        ) : (
          <button
            type="button"
            className="bg-brand-gradient inline-flex size-10 shrink-0 items-center justify-center rounded-full text-white transition hover:brightness-110 disabled:opacity-50"
            onClick={submit}
            disabled={disabled || (!text.trim() && files.length === 0)}
            aria-label={editing ? "Enregistrer la modification" : "Envoyer"}
            title={editing ? "Enregistrer" : "Envoyer"}
          >
            <SendHorizontal className="size-5" />
          </button>
        )}
      </div>
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ""))} />
      <div className="h-2" />
    </div>
  );
}
