"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageSquareText, Search } from "lucide-react";
import type { MessageSearchHit } from "@/modules/messaging/application/dto";
import { Avatar } from "@/ui/components/avatar";
import { EmptyState, Spinner } from "@/ui/components/common";
import type { DirectoryUser } from "@/ui/components/user-picker";
import { api } from "@/ui/lib/api";
import { formatDateTime } from "@/ui/lib/format";

function Highlight({ text, query }: { text: string; query: string }) {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0 || !query) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded bg-brand/30 px-0.5 text-ink">{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  );
}

export function SearchView() {
  const params = useSearchParams();
  const router = useRouter();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [result, setResult] = useState<{ users: DirectoryUser[]; messages: MessageSearchHit[] } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      const toEnd = to ? `${to}T23:59:59` : "";
      api<{ users: DirectoryUser[]; messages: MessageSearchHit[] }>(`/api/search?q=${encodeURIComponent(q)}&from=${from}&to=${toEnd}`, { signal: controller.signal })
        .then(setResult)
        .catch(() => {})
        .finally(() => setLoading(false));
      router.replace(`/recherche?q=${encodeURIComponent(q)}`, { scroll: false });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, from, to, router]);

  return (
    <div className="space-y-4 pb-6">
      <div className="panel space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="relative block min-w-0 flex-1 basis-80">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" />
            <input className="input pl-10" placeholder="Rechercher un collaborateur, un mot, une expression…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
          </label>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>Période :</span>
            <input type="date" className="input w-auto text-xs" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Depuis le" />
            <span>→</span>
            <input type="date" className="input w-auto text-xs" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Jusqu'au" />
            {loading && <Spinner className="size-4" />}
          </div>
        </div>
        <p className="px-1 text-[11px] text-faint">Les résultats se limitent strictement aux conversations dont vous êtes membre.</p>
      </div>

      {result === null || query.trim().length < 2 ? (
        <div className="panel">
          <EmptyState icon={Search} title="Recherche globale" text="Saisissez au moins deux caractères." />
        </div>
      ) : (
        <>
          {result.users.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-muted">Collaborateurs ({result.users.length})</h2>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {result.users.map((u) => (
                  <li key={u.id} className="panel flex min-w-0 items-center gap-2.5 px-3 py-2">
                    <Avatar name={`${u.firstName} ${u.lastName}`} color={u.avatarColor} src={u.avatarUrl} size="sm" />
                    <span className="min-w-0 text-sm">
                      <span className="block truncate">{u.firstName} {u.lastName}</span>
                      <span className="block truncate text-[11px] text-muted">{u.jobTitle ?? u.departmentName ?? `@${u.username}`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2 className="mb-2 text-sm font-semibold text-muted">Messages ({result.messages.length})</h2>
            {result.messages.length === 0 ? (
              <p className="panel px-4 py-3 text-sm text-muted">Aucun message ne correspond.</p>
            ) : (
              <ul className="panel divide-y divide-line overflow-hidden">
                {result.messages.map((m) => (
                  <li key={m.id}>
                    <Link href={`/messages/${m.conversationId}#m-${m.id}`} className="flex gap-3 px-4 py-2.5 hover:bg-panel">
                      <MessageSquareText className="mt-0.5 size-4 shrink-0 text-brand" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted">
                          <span className="font-medium text-soft">{m.authorName}</span> dans {m.conversationTitle} · {formatDateTime(m.createdAt)}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-sm">
                          <Highlight text={m.body} query={query.trim()} />
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
