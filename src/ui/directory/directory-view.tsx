"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BookUser, Check, Clock, Mail, MessageSquareText, MessageSquarePlus, Phone, PhoneCall, Search, Video, X } from "lucide-react";
import type { RelationStatus } from "@/modules/contacts/application/dto";
import { useCall } from "@/ui/calls/call-provider";
import { Avatar, presenceLabel } from "@/ui/components/avatar";
import { Alert, EmptyState, Skeleton } from "@/ui/components/common";
import type { DirectoryUser } from "@/ui/components/user-picker";
import { api, errorMessage } from "@/ui/lib/api";
import { useApi } from "@/ui/lib/use-api";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";
import { RequestDialog, respondToRequest, type RequestTarget } from "@/ui/contacts/request-actions";

type Person = DirectoryUser & { email: string; phone: string | null; departmentId: string | null };

export function DirectoryView({ departments }: { departments: { id: string; name: string }[] }) {
  const { viewer, presence } = useRealtime();
  const router = useRouter();
  const calls = useCall();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [department, setDepartment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [requesting, setRequesting] = useState<RequestTarget | null>(null);
  const { data } = useApi<Person[]>(`/api/users?q=${encodeURIComponent(debounced)}&department=${department}`);
  const { data: relations, reload: reloadRelations } = useApi<Record<string, RelationStatus>>("/api/contacts");
  useSocketEvent("requests:updated", reloadRelations);
  useSocketEvent("conversation:updated", reloadRelations);
  // L'administration contacte tout le monde sans demande préalable.
  const contactsAnyone = viewer.permissions.includes("directory.all");

  const guard = async (action: () => Promise<unknown>) => {
    setError(null);
    setNotice(null);
    try {
      await action();
      reloadRelations();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  /** Ouvre (ou crée) la conversation privée, puis lance l'appel demandé le cas échéant. */
  const startChat = async (userId: string, call?: { video: boolean }) => {
    setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/conversations", { json: { type: "DIRECT", userId } });
      router.push(`/messages/${id}`);
      if (call) void calls.startCall(id, call.video);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-3">
        <label className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input className="input bg-surface pl-9" placeholder="Nom, fonction, e-mail…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Rechercher un collaborateur" />
        </label>
        <select className="input w-auto bg-surface" value={department} onChange={(e) => setDepartment(e.target.value)} aria-label="Filtrer par service">
          <option value="">Tous les services</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      <RequestDialog
        target={requesting}
        onClose={() => setRequesting(null)}
        onDone={(outcome) => {
          const target = requesting;
          setRequesting(null);
          reloadRelations();
          if (outcome.status === "connected") router.push(`/messages/${outcome.conversationId}`);
          else setNotice(`Demande envoyée à ${target?.name}. Vous serez notifié(e) dès qu'elle sera acceptée.`);
        }}
      />
      {data === null ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon={BookUser}
            title="Aucun collaborateur trouvé"
            text={query || department ? "Essayez un autre nom ou un autre service." : undefined}
          />
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((p) => {
            const name = `${p.firstName} ${p.lastName}`;
            const status = presence[p.id] ?? "offline";
            return (
              <li key={p.id} className="panel flex flex-col p-5">
                <div className="flex items-center gap-3">
                  <Avatar name={name} color={p.avatarColor} src={p.avatarUrl} size="lg" presence={status} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{name}</p>
                    <p className="truncate text-xs text-muted">{p.jobTitle ?? "Collaborateur"}</p>
                    <p className="truncate text-xs text-faint">{p.departmentName ?? "Sans service"} · {presenceLabel(status)}</p>
                  </div>
                </div>
                <div className="mt-4 space-y-1.5 text-xs text-soft">
                  <a href={`mailto:${p.email}`} className="flex items-center gap-2 truncate hover:text-brand">
                    <Mail className="size-3.5 shrink-0 text-faint" /> {p.email}
                  </a>
                  {p.phone && (
                    <a href={`tel:${p.phone}`} className="flex items-center gap-2 hover:text-brand">
                      <Phone className="size-3.5 text-faint" /> {p.phone}
                    </a>
                  )}
                </div>
                {p.id !== viewer.id && relations !== null && (() => {
                  const relation = relations[p.id];
                  if (contactsAnyone || relation?.state === "connected") {
                    return (
                      <div className="mt-auto grid grid-cols-[1fr_auto_auto] gap-2 pt-4">
                        <button className="btn-ghost py-2" onClick={() => startChat(p.id)}>
                          <MessageSquareText className="size-4 text-brand" /> Message
                        </button>
                        <button className="btn-ghost px-3 py-2" onClick={() => startChat(p.id, { video: false })} disabled={calls.busy} aria-label={`Appel vocal avec ${name}`} title="Appel vocal">
                          <PhoneCall className="size-4 text-success" /> <span className="hidden sm:inline">Appel</span>
                        </button>
                        <button className="btn-ghost px-3 py-2" onClick={() => startChat(p.id, { video: true })} disabled={calls.busy} aria-label={`Appel vidéo avec ${name}`} title="Appel vidéo">
                          <Video className="size-4 text-sky" /> <span className="hidden sm:inline">Vidéo</span>
                        </button>
                      </div>
                    );
                  }
                  if (relation?.state === "incoming") {
                    return (
                      <div className="mt-auto pt-4">
                        <p className="mb-2 text-xs font-medium text-amber">Souhaite discuter avec vous</p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            className="btn-primary py-2"
                            onClick={() =>
                              guard(async () => {
                                const outcome = await respondToRequest(relation.requestId, true);
                                if (outcome.status === "connected") router.push(`/messages/${outcome.conversationId}`);
                              })
                            }
                          >
                            <Check className="size-4" /> Accepter
                          </button>
                          <button className="btn-ghost py-2" onClick={() => guard(() => respondToRequest(relation.requestId, false))}>
                            <X className="size-4" /> Refuser
                          </button>
                        </div>
                      </div>
                    );
                  }
                  if (relation?.state === "outgoing") {
                    return (
                      <div className="mt-auto flex items-center gap-2 pt-4">
                        <span className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-panel py-2 text-sm text-muted">
                          <Clock className="size-4" /> Demande envoyée
                        </span>
                        <button className="btn-ghost px-3 py-2" onClick={() => guard(() => api(`/api/requests/${relation.requestId}`, { method: "DELETE" }))} title="Annuler la demande" aria-label={`Annuler la demande envoyée à ${name}`}>
                          <X className="size-4" />
                        </button>
                      </div>
                    );
                  }
                  return (
                    <div className="mt-auto pt-4">
                      <button className="btn-primary w-full py-2" onClick={() => setRequesting({ kind: "DIRECT", userId: p.id, name })}>
                        <MessageSquarePlus className="size-4" /> Demander à discuter
                      </button>
                    </div>
                  );
                })()}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
