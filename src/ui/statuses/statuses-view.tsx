"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CircleDashed, Eye, ImagePlus, Plus, SendHorizontal, Trash2, Type, X } from "lucide-react";
import type { UserRef } from "@/modules/messaging/application/dto";
import type { StatusAuthorDto, StatusFeed, StatusItemDto } from "@/modules/statuses/application/status-service";
import { MAX_STATUS_TEXT, STATUS_BACKGROUNDS, type StatusBackground } from "@/modules/statuses/domain/status";
import { Avatar } from "@/ui/components/avatar";
import { Alert, EmptyState, PageSkeleton, Spinner } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";
import { formatListDate, formatTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";

const SLIDE_MS = 6000;
const BACKGROUND_KEYS = Object.keys(STATUS_BACKGROUNDS) as StatusBackground[];

function PublishDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<"text" | "image">("text");
  const [text, setText] = useState("");
  const [background, setBackground] = useState<StatusBackground>("violet");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const pick = (next: File | null) => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(next);
    setPreview(next ? URL.createObjectURL(next) : null);
  };

  const reset = () => {
    pick(null);
    setText("");
    setError(null);
    setMode("text");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      if (mode === "image") {
        if (!file) throw new Error("Choisissez une image.");
        const form = new FormData();
        form.set("file", file);
        form.set("text", text);
        await api("/api/statuses", { form });
      } else {
        await api("/api/statuses", { json: { text, background } });
      }
      reset();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal open={open} onClose={() => (reset(), onClose())} title="Nouveau statut">
      <form onSubmit={submit} className="space-y-3">
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-1 rounded-xl bg-panel p-1 text-sm">
          {(["text", "image"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 ${mode === m ? "bg-elevated font-medium" : "text-muted"}`}>
              {m === "text" ? <Type className="size-4" /> : <ImagePlus className="size-4" />} {m === "text" ? "Texte" : "Image"}
            </button>
          ))}
        </div>

        {mode === "text" ? (
          <>
            <div className="flex min-h-56 items-center rounded-2xl p-4" style={{ background: STATUS_BACKGROUNDS[background] }}>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={MAX_STATUS_TEXT}
                rows={5}
                placeholder="Écrivez votre statut…"
                aria-label="Texte du statut"
                className="w-full resize-none bg-transparent text-center text-lg font-medium text-white placeholder:text-white/70 focus:outline-none"
              />
            </div>
            <div className="flex justify-center gap-2" role="group" aria-label="Couleur de fond">
              {BACKGROUND_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setBackground(key)}
                  aria-label={`Fond ${key}`}
                  aria-pressed={background === key}
                  className={`size-9 rounded-full ${background === key ? "ring-2 ring-ink ring-offset-2 ring-offset-surface" : ""}`}
                  style={{ background: STATUS_BACKGROUNDS[key] }}
                />
              ))}
            </div>
          </>
        ) : (
          <>
            <label className="flex min-h-56 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-line-strong bg-panel text-sm text-muted">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- aperçu local avant envoi
                <img src={preview} alt="Aperçu du statut" className="max-h-80 w-full object-contain" />
              ) : (
                <span className="flex flex-col items-center gap-2 py-8">
                  <ImagePlus className="size-7" /> Choisir une image
                </span>
              )}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
            </label>
            <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_STATUS_TEXT} placeholder="Ajouter une légende (facultatif)" aria-label="Légende" />
          </>
        )}

        <p className="text-center text-xs text-faint">Visible 24 heures par les personnes avec qui vous avez une discussion ou un groupe en commun.</p>
        <button className="btn-primary w-full py-3" disabled={pending || (mode === "text" ? !text.trim() : !file)}>
          {pending ? <Spinner className="size-4" /> : <SendHorizontal className="size-4" />} Publier
        </button>
      </form>
    </Modal>
  );
}

interface Viewing {
  author: UserRef;
  items: StatusItemDto[];
  mine: boolean;
  index: number;
}

function StatusViewer({ viewing, onClose, onDeleted }: { viewing: Viewing; onClose: () => void; onDeleted: () => void }) {
  const router = useRouter();
  const [index, setIndex] = useState(viewing.index);
  const [reply, setReply] = useState("");
  const [typing, setTyping] = useState(false);
  const [viewers, setViewers] = useState<{ user: UserRef; at: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const item = viewing.items[index];
  const paused = typing || viewers !== null;
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  const go = (delta: number) => {
    const next = index + delta;
    if (next >= viewing.items.length) return onClose();
    setIndex(Math.max(0, next));
  };

  useEffect(() => {
    if (!viewing.mine && item && !item.viewed) void api(`/api/statuses/${item.id}/view`, { method: "POST" }).catch(() => {});
  }, [item, viewing.mine]);

  // Passage automatique au statut suivant, suspendu pendant une réponse ou la liste « Vu par ».
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => {
      setIndex((i) => {
        if (i + 1 >= viewing.items.length) {
          closeRef.current();
          return i;
        }
        return i + 1;
      });
    }, SLIDE_MS);
    return () => clearTimeout(timer);
  }, [index, paused, viewing.items.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!item) return null;

  const sendReply = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const { conversationId } = await api<{ conversationId: string }>(`/api/statuses/${item.id}/reply`, { json: { body: reply } });
      router.push(`/messages/${conversationId}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const remove = async () => {
    if (!confirm("Supprimer ce statut ?")) return;
    try {
      await api(`/api/statuses/${item.id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const showViewers = async () => {
    try {
      setViewers(await api<{ user: UserRef; at: string }[]>(`/api/statuses/${item.id}/viewers`));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={`Statut de ${viewing.author.name}`}>
      <div className="pt-safe px-3">
        <div className="flex gap-1 pt-2" aria-hidden>
          {viewing.items.map((s, i) => (
            <span key={s.id} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
              <span
                key={i === index ? `active-${index}` : undefined}
                className={`block h-full bg-white ${i < index ? "w-full" : i === index ? "status-progress" : "w-0"}`}
                style={i === index ? { animationDuration: `${SLIDE_MS}ms`, animationPlayState: paused ? "paused" : "running" } : undefined}
              />
            </span>
          ))}
        </div>
        <div className="flex items-center gap-3 py-3">
          <Avatar name={viewing.author.name} color={viewing.author.avatarColor} src={viewing.author.avatarUrl} size="sm" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="block truncate font-medium">{viewing.mine ? "Mon statut" : viewing.author.name}</span>
            <span className="text-xs text-white/60">{formatTime(item.createdAt)}</span>
          </p>
          {viewing.mine && (
            <button onClick={remove} className="inline-flex size-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Supprimer ce statut">
              <Trash2 className="size-5" />
            </button>
          )}
          <button onClick={onClose} className="inline-flex size-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Fermer">
            <X className="size-5" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center" style={item.background ? { background: STATUS_BACKGROUNDS[item.background] } : undefined}>
        {item.mediaUrl ? (
          <div className="flex h-full w-full flex-col items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- image privée servie par l'API authentifiée */}
            <img src={item.mediaUrl} alt={item.text ?? `Statut de ${viewing.author.name}`} className="min-h-0 max-w-full flex-1 object-contain" />
            {item.text && <p className="w-full bg-black/60 px-4 py-3 text-center text-sm break-words whitespace-pre-wrap">{item.text}</p>}
          </div>
        ) : (
          <p className="max-w-2xl px-6 text-center text-2xl leading-snug font-medium break-words whitespace-pre-wrap">{item.text}</p>
        )}
        <button onClick={() => go(-1)} className="absolute inset-y-0 left-0 w-1/3" aria-label="Statut précédent" />
        <button onClick={() => go(1)} className="absolute inset-y-0 right-0 w-1/3" aria-label="Statut suivant" />
      </div>

      <div className="pb-safe px-3 py-3">
        {error && <p className="mb-2 text-center text-xs text-red-300">{error}</p>}
        {viewing.mine ? (
          <button onClick={showViewers} className="mx-auto flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/20">
            <Eye className="size-4" /> Vu par {item.viewCount ?? 0}
          </button>
        ) : (
          <form onSubmit={sendReply} className="mx-auto flex max-w-xl gap-2">
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              maxLength={3500}
              placeholder="Répondre…"
              aria-label="Répondre au statut"
              className="min-w-0 flex-1 rounded-full bg-white/10 px-4 py-2.5 text-sm text-white placeholder:text-white/60 focus:outline-none"
            />
            <button className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-50" disabled={!reply.trim()} aria-label="Envoyer la réponse">
              <SendHorizontal className="size-5" />
            </button>
          </form>
        )}
      </div>

      {viewers && (
        <div className="absolute inset-x-0 bottom-0 z-10 max-h-[60%] overflow-y-auto rounded-t-3xl bg-surface p-4 text-ink">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Vu par {viewers.length}</h2>
            <button onClick={() => setViewers(null)} className="icon-btn size-8" aria-label="Fermer la liste">
              <X className="size-4" />
            </button>
          </div>
          {viewers.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Personne pour l&apos;instant.</p>
          ) : (
            <ul className="space-y-2">
              {viewers.map((v) => (
                <li key={v.user.id} className="flex items-center gap-3 text-sm">
                  <Avatar name={v.user.name} color={v.user.avatarColor} src={v.user.avatarUrl} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{v.user.name}</span>
                  <span className="text-xs text-muted">{formatTime(v.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function AuthorRow({ entry, onOpen }: { entry: StatusAuthorDto; onOpen: () => void }) {
  const last = entry.items.at(-1);
  return (
    <li>
      <button onClick={onOpen} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-hover">
        <span className={`rounded-full p-0.5 ring-2 ${entry.unseen > 0 ? "ring-brand" : "ring-line-strong"}`}>
          <Avatar name={entry.author.name} color={entry.author.avatarColor} src={entry.author.avatarUrl} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{entry.author.name}</span>
          <span className="text-xs text-muted">{last ? formatListDate(last.createdAt) : ""} · {entry.items.length} statut{entry.items.length > 1 ? "s" : ""}</span>
        </span>
      </button>
    </li>
  );
}

/** Statuts éphémères (24 h), comme l'onglet « Actus » de WhatsApp. */
export function StatusesView() {
  const { viewer } = useRealtime();
  const canPublish = viewer.permissions.includes("statuses.publish");
  const { data, error, reload } = useApi<StatusFeed>("/api/statuses");
  const [publishing, setPublishing] = useState(false);
  const [viewing, setViewing] = useState<Viewing | null>(null);

  useSocketEvent("statuses:updated", reload);

  const self: UserRef = { id: viewer.id, name: viewer.name, username: viewer.username, avatarColor: viewer.avatarColor, avatarUrl: viewer.avatarUrl };
  const mine = data?.mine ?? [];
  const unseen = (data?.others ?? []).filter((e) => e.unseen > 0);
  const seen = (data?.others ?? []).filter((e) => e.unseen === 0);

  const openAuthor = (entry: StatusAuthorDto) => {
    const first = entry.items.findIndex((i) => !i.viewed);
    setViewing({ author: entry.author, items: entry.items, mine: false, index: first === -1 ? 0 : first });
  };

  return (
    <div className="pb-6">
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {data === null && !error ? (
        <PageSkeleton />
      ) : (
        <div className="space-y-3">
          <section className="panel p-2">
            <div className="flex items-center gap-3 pr-1">
              <button
                onClick={() => (mine.length > 0 ? setViewing({ author: self, items: mine, mine: true, index: 0 }) : canPublish && setPublishing(true))}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-hover"
              >
                <span className={`rounded-full p-0.5 ${mine.length > 0 ? "ring-2 ring-line-strong" : ""}`}>
                  <Avatar name={viewer.name} color={viewer.avatarColor} src={viewer.avatarUrl} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Mon statut</span>
                  <span className="block truncate text-xs text-muted">{mine.length > 0 ? `${mine.length} statut${mine.length > 1 ? "s" : ""} · Appuyez pour voir` : "Appuyez pour publier"}</span>
                </span>
              </button>
              <span className="hidden text-xs text-muted md:block">Partagez un texte ou une image pendant 24 heures.</span>
              {canPublish && (
              <button className="btn-primary shrink-0" onClick={() => setPublishing(true)}>
                <Plus className="size-4" /> Nouveau statut
              </button>
              )}
            </div>
          </section>

          {unseen.length > 0 && (
            <section className="panel p-2">
              <h2 className="px-2 py-1 text-xs font-semibold text-muted">Récents</h2>
              <ul className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{unseen.map((e) => <AuthorRow key={e.author.id} entry={e} onOpen={() => openAuthor(e)} />)}</ul>
            </section>
          )}
          {seen.length > 0 && (
            <section className="panel p-2">
              <h2 className="px-2 py-1 text-xs font-semibold text-muted">Déjà vus</h2>
              <ul className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{seen.map((e) => <AuthorRow key={e.author.id} entry={e} onOpen={() => openAuthor(e)} />)}</ul>
            </section>
          )}
          {unseen.length === 0 && seen.length === 0 && (
            <div className="panel">
              <EmptyState icon={CircleDashed} title="Aucun statut récent" text="Les statuts de vos contacts et des membres de vos groupes apparaîtront ici." />
            </div>
          )}
        </div>
      )}

      <PublishDialog open={publishing} onClose={() => setPublishing(false)} onDone={() => (setPublishing(false), reload())} />
      {viewing && (
        <StatusViewer
          key={viewing.items[0]?.id}
          viewing={viewing}
          onClose={() => (setViewing(null), reload())}
          onDeleted={() => (setViewing(null), reload())}
        />
      )}
    </div>
  );
}
