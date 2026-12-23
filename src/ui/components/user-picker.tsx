"use client";

import { useEffect, useState } from "react";
import { Check, Search } from "lucide-react";
import type { RelationStatus } from "@/modules/contacts/application/dto";
import { api } from "@/ui/lib/api";
import { useApi } from "@/ui/lib/use-api";
import { Avatar } from "./avatar";

export interface DirectoryUser {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  avatarColor: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  departmentName: string | null;
  online: boolean;
}

/**
 * Sélection de collaborateurs dans l'annuaire (simple ou multiple).
 * `markInvitations` (ajout à un groupe) : signale les personnes qui devront accepter une invitation.
 */
export function UserPicker({
  selected,
  onChange,
  exclude = [],
  multiple = true,
  markInvitations = false,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
  exclude?: string[];
  multiple?: boolean;
  markInvitations?: boolean;
}) {
  const { data: relations } = useApi<Record<string, RelationStatus>>(markInvitations ? "/api/contacts" : null);
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<DirectoryUser[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<DirectoryUser[]>(`/api/users?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then(setUsers)
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const toggle = (id: string) => {
    if (!multiple) return onChange([id]);
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  };

  const visible = users.filter((u) => !exclude.includes(u.id));

  return (
    <div>
      <label className="relative block">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
        <input className="input pl-9" placeholder="Rechercher un collaborateur…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      </label>
      <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto">
        {visible.map((user) => {
          const name = `${user.firstName} ${user.lastName}`;
          const active = selected.includes(user.id);
          return (
            <li key={user.id}>
              <button
                type="button"
                onClick={() => toggle(user.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition ${active ? "bg-brand-soft" : "hover:bg-hover"}`}
              >
                <Avatar name={name} color={user.avatarColor} src={user.avatarUrl} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{name}</span>
                  <span className="block truncate text-xs text-muted">{[user.jobTitle, user.departmentName].filter(Boolean).join(" · ") || `@${user.username}`}</span>
                </span>
                {relations && relations[user.id]?.state !== "connected" && <span className="chip shrink-0 bg-amber/15 text-amber">Invitation</span>}
                {active && <Check className="size-4 text-brand" />}
              </button>
            </li>
          );
        })}
        {visible.length === 0 && <li className="py-6 text-center text-sm text-muted">Aucun collaborateur trouvé.</li>}
      </ul>
    </div>
  );
}
