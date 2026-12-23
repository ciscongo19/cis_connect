"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock, MessageSquareText, Search, Send, UserRound, UsersRound } from "lucide-react";
import type { DiscoverableGroup, RelationStatus } from "@/modules/contacts/application/dto";
import { Avatar } from "@/ui/components/avatar";
import { Skeleton } from "@/ui/components/common";
import type { DirectoryUser } from "@/ui/components/user-picker";
import { api } from "@/ui/lib/api";
import { useApi } from "@/ui/lib/use-api";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";
import { respondToRequest, type RequestTarget } from "./request-actions";

type Mode = "person" | "group";

const pill = "inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition";

function useDebounced(value: string) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), 250);
    return () => clearTimeout(t);
  }, [value]);
  return debounced;
}

function ListSkeleton() {
  return (
    <div className="space-y-1.5 p-1.5">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-11" />
      ))}
    </div>
  );
}

/**
 * Choix du destinataire d'une demande : un collègue (qui approuve lui-même)
 * ou un groupe (approuvé par ses administrateurs).
 */
export function NewRequestPanel({ onRequest, guard }: { onRequest: (target: RequestTarget) => void; guard: (action: () => Promise<unknown>) => void }) {
  const router = useRouter();
  const { viewer } = useRealtime();
  const [mode, setMode] = useState<Mode>("person");
  const [query, setQuery] = useState("");
  const q = useDebounced(query);

  const people = useApi<DirectoryUser[]>(mode === "person" ? `/api/users?q=${encodeURIComponent(q)}` : null);
  const relations = useApi<Record<string, RelationStatus>>("/api/contacts");
  const groups = useApi<DiscoverableGroup[]>(mode === "group" ? `/api/groups?q=${encodeURIComponent(q)}` : null);
  const refresh = () => {
    relations.reload();
    groups.reload();
  };
  useSocketEvent("requests:updated", refresh);
  useSocketEvent("conversation:updated", refresh);
  const contactsAnyone = viewer.permissions.includes("directory.all");

  const openChat = (userId: string) =>
    guard(async () => {
      const { id } = await api<{ id: string }>("/api/conversations", { json: { type: "DIRECT", userId } });
      router.push(`/messages/${id}`);
    });

  const personAction = (p: DirectoryUser, name: string) => {
    const relation = relations.data?.[p.id];
    if (contactsAnyone || relation?.state === "connected") {
      return (
        <button className={`${pill} bg-panel text-soft hover:bg-hover hover:text-ink`} onClick={() => openChat(p.id)}>
          <MessageSquareText className="size-3.5 text-brand" /> Écrire
        </button>
      );
    }
    if (relation?.state === "outgoing") {
      return (
        <span className={`${pill} bg-panel text-muted`} title={`En attente de l'approbation de ${name}`}>
          <Clock className="size-3.5" /> En attente
        </span>
      );
    }
    if (relation?.state === "incoming") {
      return (
        <button
          className={`${pill} bg-amber/15 text-amber hover:bg-amber/25`}
          onClick={() =>
            guard(async () => {
              const outcome = await respondToRequest(relation.requestId, true);
              if (outcome.status === "connected") router.push(`/messages/${outcome.conversationId}`);
            })
          }
        >
          <Check className="size-3.5" /> Accepter sa demande
        </button>
      );
    }
    return (
      <button className={`${pill} bg-brand text-white hover:bg-brand-strong`} onClick={() => onRequest({ kind: "DIRECT", userId: p.id, name })}>
        <Send className="size-3.5" /> Demander
      </button>
    );
  };

  const groupAction = (g: DiscoverableGroup) => {
    const status = g.status;
    if (status.state === "member" || status.state === "manager") {
      return (
        <button className={`${pill} bg-panel text-soft hover:bg-hover hover:text-ink`} onClick={() => router.push(`/messages/${g.id}`)}>
          <MessageSquareText className="size-3.5 text-brand" /> Ouvrir
        </button>
      );
    }
    if (status.state === "requested") {
      return (
        <span className={`${pill} bg-panel text-muted`}>
          <Clock className="size-3.5" /> En attente
        </span>
      );
    }
    if (status.state === "invited") {
      return (
        <button
          className={`${pill} bg-amber/15 text-amber hover:bg-amber/25`}
          onClick={() =>
            guard(async () => {
              const outcome = await respondToRequest(status.requestId, true);
              if (outcome.status === "connected") router.push(`/messages/${outcome.conversationId}`);
            })
          }
        >
          <Check className="size-3.5" /> Rejoindre
        </button>
      );
    }
    return (
      <button className={`${pill} bg-brand text-white hover:bg-brand-strong`} onClick={() => onRequest({ kind: "GROUP_JOIN", conversationId: g.id, name: g.title, approvers: g.managerNames })}>
        <Send className="size-3.5" /> Demander
      </button>
    );
  };

  const modes: { id: Mode; label: string; icon: typeof UserRound }[] = [
    { id: "person", label: "Un collègue", icon: UserRound },
    { id: "group", label: "Un groupe", icon: UsersRound },
  ];

  const personList = (people.data ?? []).filter((p) => p.id !== viewer.id);

  return (
    <section className="panel flex flex-col overflow-hidden lg:sticky lg:top-4 lg:max-h-[calc(100dvh-8rem)]">
      <header className="space-y-2 border-b border-line p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Nouvelle demande</h2>
          <div className="flex rounded-lg bg-panel p-0.5" role="tablist">
            {modes.map((m) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={mode === m.id}
                onClick={() => (setMode(m.id), setQuery(""))}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition ${mode === m.id ? "bg-brand-gradient-soft font-medium text-ink" : "text-muted hover:text-ink"}`}
              >
                <m.icon className="size-3.5" /> {m.label}
              </button>
            ))}
          </div>
        </div>
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input
            className="input py-2 pl-9"
            placeholder={mode === "person" ? "Nom, fonction, service…" : "Nom du groupe…"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={mode === "person" ? "Rechercher un collègue" : "Rechercher un groupe"}
          />
        </label>
        <p className="text-[11px] text-muted">
          {mode === "person" ? "La personne choisie approuve votre demande de discussion." : "Les administrateurs du groupe approuvent votre adhésion."}
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {mode === "person" ? (
          people.data === null || relations.data === null ? (
            <ListSkeleton />
          ) : personList.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted">Aucun collègue trouvé.</p>
          ) : (
            <ul>
              {personList.map((p) => {
                const name = `${p.firstName} ${p.lastName}`;
                return (
                  <li key={p.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-hover/50">
                    <Avatar name={name} color={p.avatarColor} src={p.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{name}</span>
                      <span className="block truncate text-xs text-muted">{[p.jobTitle, p.departmentName].filter(Boolean).join(" · ") || "Collaborateur"}</span>
                    </span>
                    {personAction(p, name)}
                  </li>
                );
              })}
            </ul>
          )
        ) : groups.data === null ? (
          <ListSkeleton />
        ) : groups.data.length === 0 ? (
          <p className="py-5 text-center text-sm text-muted">Aucun groupe trouvé.</p>
        ) : (
          <ul>
            {groups.data.map((g) => (
              <li key={g.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-hover/50">
                <Avatar name={g.title} color={g.avatarColor} group size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{g.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {g.memberCount} membres · {g.managerNames.length ? `Approuvé par ${g.managerNames.join(", ")}` : "Approuvé par l'administration"}
                  </span>
                </span>
                {groupAction(g)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
