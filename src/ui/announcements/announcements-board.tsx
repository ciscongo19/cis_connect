"use client";

import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, CheckCircle2, Eye, Megaphone, Plus, Search } from "lucide-react";
import type { AnnouncementView } from "@/modules/announcements/domain/announcement";
import { Alert, EmptyState, Skeleton, Spinner } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";
import { formatDateTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";

type Item = Omit<AnnouncementView, "publishedAt" | "archivedAt" | "readAt" | "acknowledgedAt"> & {
  publishedAt: string;
  archivedAt: string | null;
  readAt: string | null;
  acknowledgedAt: string | null;
};

const PRIORITY = {
  NORMAL: { label: "Information", className: "bg-sky/15 text-sky", border: "border-l-sky" },
  IMPORTANT: { label: "Important", className: "bg-amber/15 text-amber", border: "border-l-amber" },
  URGENT: { label: "Urgent", className: "bg-danger/15 text-danger", border: "border-l-danger" },
} as const;

export function AnnouncementsBoard({ canPublish, canPublishAll, departments }: { canPublish: boolean; canPublishAll: boolean; departments: { id: string; name: string }[] }) {
  const { viewer, refreshCounters } = useRealtime();
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [composing, setComposing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, reload } = useApi<Item[]>(`/api/announcements?archived=${archived ? 1 : 0}&q=${encodeURIComponent(debounced)}`);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  useSocketEvent("announcement:new", reload);

  // Marque comme lues les annonces affichées.
  useEffect(() => {
    const unread = (data ?? []).filter((a) => !a.readAt && a.authorId !== viewer.id);
    if (unread.length === 0) return;
    Promise.all(unread.map((a) => api(`/api/announcements/${a.id}/read`, { method: "POST" }).catch(() => {}))).then(refreshCounters);
  }, [data, viewer.id, refreshCounters]);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      reload();
      refreshCounters();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-surface p-1 text-sm">
          {[false, true].map((value) => (
            <button key={String(value)} onClick={() => setArchived(value)} className={`rounded-lg px-4 py-2 ${archived === value ? "bg-elevated font-medium" : "text-muted"}`}>
              {value ? "Archives" : "En cours"}
            </button>
          ))}
        </div>
        <label className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input className="input bg-surface pl-9" placeholder="Rechercher une annonce…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {canPublish && (
          <button className="btn-primary" onClick={() => setComposing(true)}>
            <Plus className="size-4" /> Publier une annonce
          </button>
        )}
      </div>

      {error && <Alert>{error}</Alert>}

      {data === null ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <div className="panel">
          <EmptyState icon={Megaphone} title={archived ? "Aucune annonce archivée" : "Aucune annonce"} text="Les communications officielles de la direction apparaîtront ici." />
        </div>
      ) : (
        <ul className="space-y-4">
          {data.map((a) => {
            const p = PRIORITY[a.priority];
            const mine = a.authorId === viewer.id;
            const canArchive = mine || canPublishAll;
            return (
              <li key={a.id} id={a.id} className={`panel scroll-mt-24 border-l-4 p-5 ${p.border}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`chip ${p.className}`}>{p.label}</span>
                  <span className="chip bg-panel text-muted">{a.departmentName ?? "Toute l'entreprise"}</span>
                  {a.requiresAck && <span className="chip bg-brand-soft text-brand">Accusé de lecture</span>}
                  <span className="ml-auto text-xs text-faint">{formatDateTime(a.publishedAt)}</span>
                </div>
                <h3 className="mt-3 text-lg font-semibold">{a.title}</h3>
                <p className="mt-0.5 text-xs text-muted">Publié par {a.authorName}</p>
                <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-soft">{a.body}</p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {a.requiresAck && !mine && !a.archivedAt &&
                    (a.acknowledgedAt ? (
                      <span className="chip bg-success/15 py-1 text-success">
                        <CheckCircle2 className="size-3.5" /> Lecture confirmée le {formatDateTime(a.acknowledgedAt)}
                      </span>
                    ) : (
                      <button className="btn-primary py-2" onClick={() => act(() => api(`/api/announcements/${a.id}/ack`, { method: "POST" }))}>
                        <CheckCircle2 className="size-4" /> J&apos;ai lu et pris connaissance
                      </button>
                    ))}
                  {a.stats && (
                    <span className="chip bg-panel py-1 text-muted">
                      <Eye className="size-3.5" /> Lu par {a.stats.reads}/{a.stats.audience}
                      {a.requiresAck && ` · ${a.stats.acknowledgements} confirmation${a.stats.acknowledgements > 1 ? "s" : ""}`}
                    </span>
                  )}
                  {canArchive && (
                    <button className="btn-ghost ml-auto py-2 text-xs" onClick={() => act(() => api(`/api/announcements/${a.id}`, { method: "PATCH", json: { archived: !a.archivedAt } }))}>
                      {a.archivedAt ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} {a.archivedAt ? "Restaurer" : "Archiver"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <PublishDialog open={composing} onClose={() => setComposing(false)} onPublished={() => (setComposing(false), reload())} canPublishAll={canPublishAll} departments={departments} />
    </div>
  );
}

function PublishDialog({
  open,
  onClose,
  onPublished,
  canPublishAll,
  departments,
}: {
  open: boolean;
  onClose: () => void;
  onPublished: () => void;
  canPublishAll: boolean;
  departments: { id: string; name: string }[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(form: FormData) {
    setPending(true);
    setError(null);
    try {
      await api("/api/announcements", {
        json: {
          title: form.get("title"),
          body: form.get("body"),
          priority: form.get("priority"),
          requiresAck: form.get("requiresAck") === "on",
          departmentId: form.get("departmentId") || null,
        },
      });
      onPublished();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Publier une annonce" wide>
      <form action={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div>
          <label className="label" htmlFor="a-title">Titre</label>
          <input id="a-title" name="title" className="input" required minLength={3} maxLength={200} />
        </div>
        <div>
          <label className="label" htmlFor="a-body">Contenu</label>
          <textarea id="a-body" name="body" className="input min-h-40" required minLength={3} maxLength={20000} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="a-priority">Priorité</label>
            <select id="a-priority" name="priority" className="input" defaultValue="NORMAL">
              <option value="NORMAL">Information</option>
              <option value="IMPORTANT">Important</option>
              <option value="URGENT">Urgent</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="a-dept">Destinataires</label>
            <select id="a-dept" name="departmentId" className="input" defaultValue={canPublishAll ? "" : departments[0]?.id}>
              {canPublishAll && <option value="">Toute l&apos;entreprise</option>}
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  Service : {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="flex items-center gap-3 rounded-xl bg-panel px-3.5 py-3 text-sm">
          <input type="checkbox" name="requiresAck" className="size-4 accent-[var(--color-brand)]" />
          Demander un accusé de lecture aux destinataires
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn-primary" disabled={pending}>
            {pending && <Spinner className="size-4" />} Publier
          </button>
        </div>
      </form>
    </Modal>
  );
}
