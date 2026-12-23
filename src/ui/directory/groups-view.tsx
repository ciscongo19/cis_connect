"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Clock, Compass, Crown, LogIn, Plus, Search, UsersRound, X } from "lucide-react";
import type { DiscoverableGroup } from "@/modules/contacts/application/dto";
import type { ConversationListItem } from "@/modules/messaging/application/dto";
import { Avatar } from "@/ui/components/avatar";
import { Alert, CountBadge, EmptyState, Skeleton } from "@/ui/components/common";
import { RequestDialog, respondToRequest, type RequestTarget } from "@/ui/contacts/request-actions";
import { api, errorMessage } from "@/ui/lib/api";
import { formatListDate } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { NewConversationDialog } from "@/ui/messaging/new-conversation-dialog";
import { useSocketEvent, useViewer } from "@/ui/realtime/realtime-provider";

type Tab = "mine" | "discover";

function GridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-36" />
      ))}
    </div>
  );
}

/** Groupes dont l'utilisateur est membre. */
function MyGroups({ canCreate, onDiscover }: { canCreate: boolean; onDiscover: () => void }) {
  const { data, reload } = useApi<ConversationListItem[]>("/api/conversations");
  useSocketEvent("conversation:updated", reload);
  const groups = (data ?? []).filter((c) => c.type === "GROUP");

  if (data === null) return <GridSkeleton />;
  if (groups.length === 0) {
    return (
      <div className="panel">
        <EmptyState
          icon={UsersRound}
          title="Vous n'êtes dans aucun groupe"
          text="Parcourez les groupes de l'entreprise et demandez à rejoindre ceux qui vous concernent."
          action={
            <button className="btn-primary" onClick={onDiscover}>
              <Compass className="size-4" /> Découvrir les groupes
            </button>
          }
        />
        {canCreate && <p className="pb-6 text-center text-xs text-muted">Vous pouvez aussi créer un nouveau groupe.</p>}
      </div>
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <li key={g.id}>
          <Link href={`/messages/${g.id}`} className="panel flex h-full flex-col p-5 transition hover:bg-panel">
            <div className="flex items-center gap-3">
              <Avatar name={g.title} color={g.avatarColor} src={g.avatarUrl} group size="lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{g.title}</p>
                <p className="text-xs text-muted">{g.memberCount} membres</p>
              </div>
              <CountBadge count={g.unread} tone="sky" />
            </div>
            <p className="mt-4 line-clamp-2 text-sm text-soft">{g.lastMessage?.preview ?? "Aucun message"}</p>
            <p className="mt-auto pt-3 text-[11px] text-faint">Dernière activité : {formatListDate(g.lastMessageAt)}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Tous les groupes de l'entreprise : adhésion sur demande, validée par un administrateur du groupe. */
function DiscoverGroups() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [requesting, setRequesting] = useState<RequestTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data, reload } = useApi<DiscoverableGroup[]>(`/api/groups?q=${encodeURIComponent(debounced)}`);
  useSocketEvent("requests:updated", reload);
  useSocketEvent("conversation:updated", reload);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  const guard = async (action: () => Promise<unknown>) => {
    setError(null);
    setNotice(null);
    try {
      await action();
      reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const action = (g: DiscoverableGroup) => {
    const status = g.status;
    switch (status.state) {
      case "member":
      case "manager":
        return (
          <Link href={`/messages/${g.id}`} className="btn-ghost w-full py-2">
            <LogIn className="size-4 text-brand" /> Ouvrir le groupe
          </Link>
        );
      case "requested":
        return (
          <div className="flex items-center gap-2">
            <span className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-panel py-2 text-sm text-muted">
              <Clock className="size-4" /> Demande envoyée
            </span>
            <button className="btn-ghost px-3 py-2" onClick={() => guard(() => api(`/api/requests/${status.requestId}`, { method: "DELETE" }))} aria-label={`Annuler la demande pour ${g.title}`} title="Annuler la demande">
              <X className="size-4" />
            </button>
          </div>
        );
      case "invited":
        return (
          <div>
            <p className="mb-2 text-xs font-medium text-amber">Vous êtes invité(e) à rejoindre ce groupe</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                className="btn-primary py-2"
                onClick={() =>
                  guard(async () => {
                    const outcome = await respondToRequest(status.requestId, true);
                    if (outcome.status === "connected") router.push(`/messages/${outcome.conversationId}`);
                  })
                }
              >
                <Check className="size-4" /> Rejoindre
              </button>
              <button className="btn-ghost py-2" onClick={() => guard(() => respondToRequest(status.requestId, false))}>
                <X className="size-4" /> Décliner
              </button>
            </div>
          </div>
        );
      default:
        return (
          <button className="btn-primary w-full py-2" onClick={() => setRequesting({ kind: "GROUP_JOIN", conversationId: g.id, name: g.title, approvers: g.managerNames })}>
            <Plus className="size-4" /> Demander à rejoindre
          </button>
        );
    }
  };

  return (
    <div className="space-y-4">
      <label className="relative block">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
        <input className="input bg-surface pl-9" placeholder="Nom ou description du groupe…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Rechercher un groupe" />
      </label>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      {data === null ? (
        <GridSkeleton />
      ) : data.length === 0 ? (
        <div className="panel">
          <EmptyState icon={Compass} title="Aucun groupe trouvé" text={debounced ? "Essayez un autre mot-clé." : "Aucun groupe n'a encore été créé."} />
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((g) => (
            <li key={g.id} className="panel flex flex-col p-5">
              <div className="flex items-center gap-3">
                <Avatar name={g.title} color={g.avatarColor} src={g.avatarUrl} group size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-semibold">
                    {g.title}
                    {g.status.state === "manager" && <Crown className="size-3.5 shrink-0 text-gold" aria-label="Vous êtes administrateur" />}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {g.memberCount} membres{g.ownerName && ` · Créé par ${g.ownerName}`}
                  </p>
                </div>
              </div>
              <p className="mt-3 line-clamp-2 text-sm text-soft">{g.description ?? "Pas de description."}</p>
              <p className="mt-2 text-[11px] text-faint">Dernière activité : {formatListDate(g.lastMessageAt)}</p>
              <div className="mt-auto pt-4">{action(g)}</div>
            </li>
          ))}
        </ul>
      )}
      <RequestDialog
        target={requesting}
        onClose={() => setRequesting(null)}
        onDone={(outcome) => {
          const target = requesting;
          setRequesting(null);
          reload();
          if (outcome.status === "connected") router.push(`/messages/${outcome.conversationId}`);
          else setNotice(`Demande envoyée aux administrateurs de « ${target?.name} ». Vous serez notifié(e) de leur réponse.`);
        }}
      />
    </div>
  );
}

/** Page Groupes : mes groupes, et découverte de tous les groupes avec demande d'adhésion. */
export function GroupsView() {
  const viewer = useViewer();
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get("tab") === "decouvrir" ? "discover" : "mine");
  const [creating, setCreating] = useState(false);
  const canCreate = viewer.permissions.includes("groups.create");

  const tabs: { id: Tab; label: string; icon: typeof UsersRound }[] = [
    { id: "mine", label: "Mes groupes", icon: UsersRound },
    { id: "discover", label: "Découvrir", icon: Compass },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl bg-surface p-1" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm transition ${tab === t.id ? "bg-brand-gradient-soft font-medium text-ink" : "text-muted hover:text-ink"}`}
            >
              <t.icon className="size-4" /> {t.label}
            </button>
          ))}
        </div>
        {canCreate && (
          <button className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> Nouveau groupe
          </button>
        )}
      </div>
      {tab === "mine" ? <MyGroups canCreate={canCreate} onDiscover={() => setTab("discover")} /> : <DiscoverGroups />}
      <NewConversationDialog mode={creating ? "group" : null} onClose={() => setCreating(false)} onCreated={(id) => router.push(`/messages/${id}`)} />
    </div>
  );
}
