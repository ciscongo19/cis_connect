"use client";

import { useState } from "react";
import { Check, UsersRound } from "lucide-react";
import { Alert, Skeleton } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";
import { useApi } from "@/ui/lib/use-api";

interface GroupRow {
  id: string;
  title: string;
  memberCount: number;
  memberIds: string[];
}

/** L'administrateur ajoute un collaborateur (qui a déjà un compte) à un ou plusieurs groupes. */
export function AddToGroupDialog({ user, onClose }: { user: { id: string; name: string } | null; onClose: () => void }) {
  const groups = useApi<GroupRow[]>(user ? "/api/admin/groups" : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async (group: GroupRow) => {
    if (!user) return;
    setBusy(group.id);
    setError(null);
    try {
      await api(`/api/conversations/${group.id}/members`, { json: { userIds: [user.id] } });
      groups.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open={user !== null} onClose={onClose} title={`Ajouter ${user?.name ?? ""} à un groupe`}>
      <div className="space-y-3">
        {error && <Alert>{error}</Alert>}
        {groups.data === null ? (
          <Skeleton className="h-40" />
        ) : groups.data.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Aucun groupe. Créez-en un depuis la messagerie.</p>
        ) : (
          <ul className="space-y-1">
            {groups.data.map((g) => {
              const member = user ? g.memberIds.includes(user.id) : false;
              return (
                <li key={g.id} className="flex items-center gap-3 rounded-xl bg-panel px-3 py-2.5">
                  <UsersRound className="size-4 shrink-0 text-brand" />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block truncate font-medium">{g.title}</span>
                    <span className="text-xs text-muted">{g.memberCount} membres</span>
                  </span>
                  {member ? (
                    <span className="chip bg-success/15 text-success"><Check className="size-3" /> Membre</span>
                  ) : (
                    <button className="btn-primary py-1.5 text-xs" disabled={busy !== null} onClick={() => add(g)}>
                      {busy === g.id ? "Ajout…" : "Ajouter"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-faint">Le collaborateur est notifié et voit immédiatement le groupe dans sa messagerie.</p>
      </div>
    </Modal>
  );
}
