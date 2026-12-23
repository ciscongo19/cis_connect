"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock, Inbox, Send, ShieldCheck, UsersRound, X } from "lucide-react";
import type { RequestDto } from "@/modules/contacts/application/dto";
import { Avatar } from "@/ui/components/avatar";
import { Alert, CountBadge, Skeleton } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";
import { formatListDate } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useSocketEvent } from "@/ui/realtime/realtime-provider";
import { NewRequestPanel } from "./new-request-panel";
import { RequestDialog, respondToRequest, type RequestTarget } from "./request-actions";

type Tab = "incoming" | "outgoing";

const KIND_LABEL = { DIRECT: "Discussion privée", GROUP_JOIN: "Adhésion", GROUP_INVITE: "Invitation" } as const;

function describe(r: RequestDto, tab: Tab) {
  const group = r.group?.title ?? "un groupe";
  if (tab === "incoming") {
    if (r.kind === "DIRECT") return <><b>{r.from.name}</b> souhaite discuter avec vous</>;
    if (r.kind === "GROUP_JOIN") return <><b>{r.from.name}</b> demande à rejoindre <b>{group}</b></>;
    return <><b>{r.from.name}</b> vous invite dans <b>{group}</b></>;
  }
  if (r.kind === "DIRECT") return <>Discussion avec <b>{r.to?.name}</b></>;
  if (r.kind === "GROUP_JOIN") return <>Adhésion à <b>{group}</b></>;
  return <>Invitation de <b>{r.to?.name}</b> dans <b>{group}</b></>;
}

/** Qui doit approuver : explicite sur chaque demande. */
function approval(r: RequestDto, tab: Tab) {
  if (tab === "incoming") {
    return r.kind === "GROUP_JOIN" ? (
      <span className="inline-flex items-center gap-1 text-brand">
        <ShieldCheck className="size-3" /> à approuver en tant qu&apos;administrateur du groupe
      </span>
    ) : null;
  }
  const who = r.kind === "GROUP_JOIN" ? (r.group?.managers.length ? r.group.managers.join(", ") : "les administrateurs du groupe") : (r.to?.name ?? "la personne");
  return (
    <span className="inline-flex items-center gap-1 text-amber">
      <Clock className="size-3" /> attend l&apos;approbation de {who}
    </span>
  );
}

const action = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition disabled:opacity-50";

function RequestRow({ request, tab, busy, onAccept, onDecline, onCancel }: {
  request: RequestDto;
  tab: Tab;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onCancel: () => void;
}) {
  // L'avatar montre la personne concernée, ou le groupe pour une adhésion envoyée.
  const person = tab === "incoming" ? request.from : request.kind === "GROUP_JOIN" ? null : request.to;
  return (
    <li className="flex items-center gap-3 px-4 py-3 transition hover:bg-hover/40">
      <span className="relative shrink-0">
        {person ? (
          <Avatar name={person.name} color={person.avatarColor} src={person.avatarUrl} />
        ) : (
          <Avatar name={request.group?.title ?? "Groupe"} color={request.group?.avatarColor ?? "#a855f7"} group />
        )}
        {request.group && person && (
          <span className="absolute -right-1 -bottom-1 inline-flex size-5 items-center justify-center rounded-md bg-elevated text-brand ring-2 ring-surface">
            <UsersRound className="size-3" />
          </span>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm [&_b]:font-semibold">{describe(request, tab)}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
          <span>{KIND_LABEL[request.kind]}</span>·<span>{formatListDate(request.createdAt)}</span>
          {approval(request, tab) && <>·{approval(request, tab)}</>}
        </p>
        {request.message && <p className="mt-1 line-clamp-2 text-xs text-soft italic">« {request.message} »</p>}
      </div>
      <div className="flex shrink-0 gap-1.5">
        {tab === "incoming" ? (
          <>
            <button className={`${action} bg-brand text-white hover:bg-brand-strong`} onClick={onAccept} disabled={busy}>
              <Check className="size-3.5" /> Accepter
            </button>
            <button className={`${action} bg-panel text-soft hover:bg-hover hover:text-ink`} onClick={onDecline} disabled={busy} aria-label="Refuser" title="Refuser">
              <X className="size-3.5" /> <span className="hidden sm:inline">Refuser</span>
            </button>
          </>
        ) : (
          <button className={`${action} bg-panel text-soft hover:bg-hover hover:text-danger`} onClick={onCancel} disabled={busy} title="Annuler la demande">
            <X className="size-3.5" /> Annuler
          </button>
        )}
      </div>
    </li>
  );
}

/** Demandes de mise en relation : reçues (à traiter) et envoyées (en attente d'approbation). */
export function RequestsView() {
  const router = useRouter();
  const { data, reload } = useApi<{ incoming: RequestDto[]; outgoing: RequestDto[] }>("/api/requests");
  useSocketEvent("requests:updated", reload);
  const [tab, setTab] = useState<Tab>("incoming");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [requesting, setRequesting] = useState<RequestTarget | null>(null);

  const act = async (id: string, task: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      await task();
      reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const list = data?.[tab] ?? [];
  const tabs = [
    { id: "incoming" as const, label: "Reçues", icon: Inbox, count: data?.incoming.length ?? 0 },
    { id: "outgoing" as const, label: "Envoyées", icon: Send, count: data?.outgoing.length ?? 0 },
  ];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="panel overflow-hidden">
        <header className="flex items-center gap-1 border-b border-line p-1.5" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm transition ${tab === t.id ? "bg-brand-gradient-soft font-medium text-ink" : "text-muted hover:text-ink"}`}
            >
              <t.icon className="size-3.5" /> {t.label}
              <CountBadge count={t.count} tone={t.id === "incoming" ? "amber" : "brand"} />
            </button>
          ))}
        </header>

        {(error || notice) && <div className="px-3 pt-3">{error ? <Alert>{error}</Alert> : <Alert tone="success">{notice}</Alert>}</div>}

        {data === null ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <div className="flex items-center gap-3 px-4 py-5 text-sm">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
              {tab === "incoming" ? <Inbox className="size-4" /> : <Send className="size-4" />}
            </span>
            <p className="text-muted">
              <span className="font-medium text-ink">{tab === "incoming" ? "Aucune demande à traiter." : "Aucune demande en attente."}</span>{" "}
              {tab === "incoming" ? "Les demandes de discussion, d'adhésion et les invitations arriveront ici." : "Choisissez un collègue ou un groupe dans « Nouvelle demande »."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((r) => (
              <RequestRow
                key={r.id}
                request={r}
                tab={tab}
                busy={busy === r.id}
                onAccept={() =>
                  act(r.id, async () => {
                    const outcome = await respondToRequest(r.id, true);
                    if (outcome.status === "connected") router.push(`/messages/${outcome.conversationId}`);
                  })
                }
                onDecline={() => act(r.id, () => respondToRequest(r.id, false))}
                onCancel={() => act(r.id, () => api(`/api/requests/${r.id}`, { method: "DELETE" }))}
              />
            ))}
          </ul>
        )}
      </section>

      <NewRequestPanel onRequest={setRequesting} guard={(task) => act("panel", task)} />

      <RequestDialog
        target={requesting}
        onClose={() => setRequesting(null)}
        onDone={(outcome) => {
          const target = requesting;
          setRequesting(null);
          reload();
          if (outcome.status === "connected") return router.push(`/messages/${outcome.conversationId}`);
          setTab("outgoing");
          setNotice(target?.kind === "DIRECT" ? `Demande envoyée à ${target.name} : en attente de son approbation.` : `Demande envoyée : en attente de l'approbation des responsables de « ${target?.name} ».`);
        }}
      />
    </div>
  );
}
