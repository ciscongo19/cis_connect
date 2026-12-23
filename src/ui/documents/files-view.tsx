"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Eye, FileSpreadsheet, FileText, FolderOpen, Image as ImageIcon, Search } from "lucide-react";
import { EmptyState, Skeleton } from "@/ui/components/common";
import { formatBytes, formatListDate } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";

interface FileItem {
  id: string;
  conversationId: string;
  conversationTitle: string;
  uploaderName: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

function FileIcon({ mime }: { mime: string }) {
  if (mime.startsWith("image/")) return <ImageIcon className="size-5" />;
  if (mime.includes("sheet") || mime.includes("excel") || mime.includes("csv")) return <FileSpreadsheet className="size-5" />;
  return <FileText className="size-5" />;
}

const PREVIEWABLE = /^(image\/|application\/pdf)/;

export function FilesView() {
  const [kind, setKind] = useState<"" | "document" | "image">("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const { data } = useApi<FileItem[]>(`/api/files?kind=${kind}&q=${encodeURIComponent(debounced)}`);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-surface p-1 text-sm">
          {([["", "Tous"], ["document", "Documents"], ["image", "Images"]] as const).map(([value, label]) => (
            <button key={value} onClick={() => setKind(value)} className={`rounded-lg px-4 py-2 ${kind === value ? "bg-elevated font-medium" : "text-muted"}`}>
              {label}
            </button>
          ))}
        </div>
        <label className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input className="input bg-surface pl-9" placeholder="Nom du fichier…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <p className="text-xs text-faint">Seuls les fichiers des conversations auxquelles vous participez sont listés.</p>

      {data === null ? (
        <Skeleton className="h-80" />
      ) : data.length === 0 ? (
        <div className="panel">
          <EmptyState icon={FolderOpen} title="Aucun fichier" text="Les documents partagés dans vos conversations apparaîtront ici." />
        </div>
      ) : (
        <div className="panel overflow-hidden">
          <ul className="divide-y divide-line">
            {data.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                  <FileIcon mime={f.mimeType} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{f.originalName}</p>
                  <p className="truncate text-xs text-muted">
                    {formatBytes(f.size)} · {f.uploaderName} ·{" "}
                    <Link href={`/messages/${f.conversationId}`} className="text-brand hover:underline">{f.conversationTitle}</Link> · {formatListDate(f.createdAt)}
                  </p>
                </div>
                {PREVIEWABLE.test(f.mimeType) && (
                  <a href={`/api/files/${f.id}`} target="_blank" rel="noopener" className="icon-btn" aria-label={`Aperçu de ${f.originalName}`}>
                    <Eye className="size-4" />
                  </a>
                )}
                <a href={`/api/files/${f.id}?download=1`} className="icon-btn" aria-label={`Télécharger ${f.originalName}`}>
                  <Download className="size-4" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
