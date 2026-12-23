"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Check, Copy, KeyRound, Link2, Mail, Pencil, Plus, Power, Search, Share2, ShieldCheck, Trash2, UsersRound, X } from "lucide-react";
import { Avatar } from "@/ui/components/avatar";
import { Alert, Skeleton, Spinner } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";
import { formatDateTime, formatRelative } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useViewer } from "@/ui/realtime/realtime-provider";
import { AddToGroupDialog } from "./add-to-group-dialog";
import { ShareLink } from "./share-link";

interface UserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  jobTitle: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  status: "ACTIVE" | "DISABLED" | "PENDING";
  departmentId: string | null;
  departmentName: string | null;
  roles: string[];
  lastLoginAt: string | null;
}

interface InvitationRow {
  id: string;
  email: string;
  roleCode: string;
  departmentName: string | null;
  invitedByName: string;
  groupTitle: string | null;
  expiresAt: string;
}

const STATUS = {
  ACTIVE: { label: "Actif", className: "bg-success/15 text-success" },
  DISABLED: { label: "Désactivé", className: "bg-danger/15 text-danger" },
  PENDING: { label: "En attente", className: "bg-amber/15 text-amber" },
} as const;

type Option = { value: string; label: string };

function LinkResult({ link, onClose }: { link: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <Alert tone="success">Lien généré. Transmettez-le au collaborateur par un canal sûr : il est personnel et à usage unique.</Alert>
      <div className="flex gap-2">
        <input className="input font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
        <button className="btn-ghost" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
          <Copy className="size-4" /> {copied ? "Copié" : "Copier"}
        </button>
      </div>
      <div className="flex justify-end">
        <button className="btn-primary" onClick={onClose}>Terminé</button>
      </div>
    </div>
  );
}

export function UsersAdmin({ roles, departments, canManageAdmins }: { roles: Option[]; departments: Option[]; canManageAdmins: boolean }) {
  const viewer = useViewer();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("");
  const params = useSearchParams();
  // ?invite=<groupId> : ouvert depuis un groupe pour inviter quelqu'un qui n'a pas encore de compte.
  const inviteGroup = params.get("invite");
  const [tab, setTab] = useState<"users" | "invitations">("users");
  const [dialog, setDialog] = useState<
    | null
    | { type: "create" }
    | { type: "invite" }
    | { type: "edit"; user: UserRow }
    | { type: "link"; link: string }
    | { type: "share"; link: string; email?: string; message: string }
  >(inviteGroup ? { type: "invite" } : null);
  const [groupTarget, setGroupTarget] = useState<{ id: string; name: string } | null>(null);
  const groups = useApi<{ id: string; title: string }[]>(dialog?.type === "invite" ? "/api/admin/groups" : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const users = useApi<UserRow[]>(`/api/admin/users?q=${encodeURIComponent(debounced)}&status=${status}`);
  const invitations = useApi<InvitationRow[]>(tab === "invitations" ? "/api/admin/invitations" : null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  const roleLabel = (code: string) => roles.find((r) => r.value === code)?.label ?? code;
  const grantable = roles.filter((r) => canManageAdmins || !["SUPER_ADMIN", "ADMIN", "AUDITOR"].includes(r.value));

  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setError(null);
    setPending(true);
    try {
      const result = await fn();
      users.reload();
      invitations.reload();
      return result;
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  const formValues = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, v === "" ? null : v]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-surface p-1 text-sm">
          <button onClick={() => setTab("users")} className={`rounded-lg px-4 py-2 ${tab === "users" ? "bg-elevated font-medium" : "text-muted"}`}>Comptes</button>
          <button onClick={() => setTab("invitations")} className={`rounded-lg px-4 py-2 ${tab === "invitations" ? "bg-elevated font-medium" : "text-muted"}`}>Invitations</button>
        </div>
        {tab === "users" && (
          <>
            <label className="relative min-w-52 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
              <input className="input bg-surface pl-9" placeholder="Rechercher…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <select className="input w-auto bg-surface" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut">
              <option value="">Tous les statuts</option>
              <option value="ACTIVE">Actifs</option>
              <option value="PENDING">En attente de validation</option>
              <option value="DISABLED">Désactivés</option>
            </select>
          </>
        )}
        <div className="ml-auto flex gap-2">
          <button
            className="btn-ghost"
            title="Lien de la page « Créer un compte » à envoyer aux collaborateurs"
            onClick={() =>
              setDialog({
                type: "share",
                link: `${window.location.origin}/inscription`,
                message: "Rejoignez CIS Connect, la messagerie interne de CIS Congo : créez votre compte ici",
              })
            }
          >
            <Share2 className="size-4" /> Lien d&apos;inscription
          </button>
          <button className="btn-ghost" onClick={() => (setError(null), setDialog({ type: "invite" }))}>
            <Mail className="size-4" /> Inviter
          </button>
          <button className="btn-primary" onClick={() => (setError(null), setDialog({ type: "create" }))}>
            <Plus className="size-4" /> Créer un compte
          </button>
        </div>
      </div>

      {error && !dialog && <Alert>{error}</Alert>}

      {tab === "users" ? (
        users.data === null ? (
          <Skeleton className="h-96" />
        ) : (
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-4 py-3 font-medium">Collaborateur</th>
                  <th className="px-4 py-3 font-medium">Service</th>
                  <th className="px-4 py-3 font-medium">Rôles</th>
                  <th className="px-4 py-3 font-medium">Dernière connexion</th>
                  <th className="px-4 py-3 font-medium">Statut</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {users.data.map((u) => (
                  <tr key={u.id} className={u.status === "DISABLED" ? "opacity-60" : ""}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={`${u.firstName} ${u.lastName}`} color={u.avatarColor} src={u.avatarUrl} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{u.firstName} {u.lastName}</p>
                          <p className="truncate text-xs text-muted">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-soft">{u.departmentName ?? "—"}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {u.roles.map((r) => (
                          <span key={r} className={`chip ${r === "SUPER_ADMIN" || r === "ADMIN" ? "bg-gold/15 text-gold" : "bg-brand-soft text-brand"}`}>{roleLabel(r)}</span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{u.lastLoginAt ? formatRelative(u.lastLoginAt) : "Jamais"}</td>
                    <td className="px-4 py-3">
                      <span className={`chip ${STATUS[u.status].className}`}>{STATUS[u.status].label}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {u.status === "PENDING" && (
                          <>
                            <button className="btn-primary py-1.5 text-xs" onClick={() => run(() => api(`/api/admin/users/${u.id}/status`, { json: { status: "ACTIVE" } }))}>
                              <Check className="size-3.5" /> Valider
                            </button>
                            <button
                              className="icon-btn size-8 hover:text-danger"
                              title="Refuser l'inscription"
                              onClick={() => confirm(`Refuser l'inscription de ${u.email} ?`) && run(() => api(`/api/admin/users/${u.id}/status`, { json: { status: "DISABLED" } }))}
                            >
                              <X className="size-4" />
                            </button>
                          </>
                        )}
                        {u.status === "ACTIVE" && (
                          <button className="icon-btn size-8" title="Ajouter à un groupe" onClick={() => setGroupTarget({ id: u.id, name: `${u.firstName} ${u.lastName}` })}>
                            <UsersRound className="size-4" />
                          </button>
                        )}
                        {viewer.permissions.includes("permissions.manage") && u.id !== viewer.id && u.status === "ACTIVE" && (
                          <Link className="icon-btn size-8" title="Gérer les permissions" aria-label={`Gérer les permissions de ${u.firstName} ${u.lastName}`} href={`/admin/permissions?user=${u.id}`}>
                            <ShieldCheck className="size-4" />
                          </Link>
                        )}
                        <button className="icon-btn size-8" title="Modifier" onClick={() => (setError(null), setDialog({ type: "edit", user: u }))}>
                          <Pencil className="size-4" />
                        </button>
                        <button
                          className="icon-btn size-8"
                          title="Générer un lien de réinitialisation"
                          onClick={async () => {
                            const r = await run(() => api<{ link: string }>(`/api/admin/users/${u.id}/reset-link`, { method: "POST" }));
                            if (r) setDialog({ type: "link", link: r.link });
                          }}
                        >
                          <KeyRound className="size-4" />
                        </button>
                        {u.id !== viewer.id && u.status !== "PENDING" && (
                          <button
                            className={`icon-btn size-8 ${u.status === "ACTIVE" ? "hover:text-danger" : "hover:text-success"}`}
                            title={u.status === "ACTIVE" ? "Désactiver le compte" : "Réactiver le compte"}
                            onClick={() => {
                              const next = u.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
                              if (next === "DISABLED" && !confirm(`Désactiver ${u.firstName} ${u.lastName} ? Toutes ses sessions seront fermées immédiatement.`)) return;
                              void run(() => api(`/api/admin/users/${u.id}/status`, { json: { status: next } }));
                            }}
                          >
                            <Power className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : invitations.data === null ? (
        <Skeleton className="h-60" />
      ) : invitations.data.length === 0 ? (
        <div className="panel p-10 text-center text-sm text-muted">Aucune invitation en attente.</div>
      ) : (
        <ul className="panel divide-y divide-line">
          {invitations.data.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Link2 className="size-4 text-brand" />
              <span className="min-w-0 flex-1 text-sm">
                {i.email}
                <span className="block text-xs text-muted">
                  {roleLabel(i.roleCode)} · {i.departmentName ?? "Sans service"}{i.groupTitle && ` · groupe « ${i.groupTitle} »`} · par {i.invitedByName} · expire le {formatDateTime(i.expiresAt)}
                </span>
              </span>
              <button className="btn-danger py-1.5 text-xs" onClick={() => run(() => api(`/api/admin/invitations/${i.id}`, { method: "DELETE" }))}>
                <Trash2 className="size-3.5" /> Révoquer
              </button>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={dialog?.type === "create" ? "Créer un compte" : dialog?.type === "invite" ? "Inviter un collaborateur" : dialog?.type === "edit" ? "Modifier le compte" : dialog?.type === "share" ? "Envoyer le lien" : "Lien sécurisé"}
      >
        {error && <div className="mb-3"><Alert>{error}</Alert></div>}
        {dialog?.type === "link" && <LinkResult link={dialog.link} onClose={() => setDialog(null)} />}
        {dialog?.type === "share" && (
          <div className="space-y-3">
            <Alert tone="success">
              {dialog.email
                ? "Invitation créée. Envoyez ce lien personnel (valable 7 jours) : en créant son compte, la personne rejoindra directement le groupe choisi."
                : "Envoyez ce lien : chacun crée son compte puis se connecte avec son e-mail. Vous pourrez ensuite l'ajouter aux groupes."}
            </Alert>
            <ShareLink link={dialog.link} email={dialog.email} message={dialog.message} />
            <div className="flex justify-end">
              <button className="btn-primary" onClick={() => setDialog(null)}>Terminé</button>
            </div>
          </div>
        )}

        {dialog?.type === "create" && (
          <form
            className="space-y-3"
            action={async (form) => {
              const r = await run(() => api<{ activationLink: string }>("/api/admin/users", { json: formValues(form) }));
              if (r) setDialog({ type: "link", link: r.activationLink });
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <input name="firstName" className="input" placeholder="Prénom" required />
              <input name="lastName" className="input" placeholder="Nom" required />
            </div>
            <input name="email" type="email" className="input" placeholder="E-mail professionnel" required />
            <input name="jobTitle" className="input" placeholder="Fonction" />
            <input name="phone" className="input" placeholder="Téléphone" />
            <RoleDepartmentFields roles={grantable} departments={departments} />
            <p className="text-xs text-muted">Un lien d&apos;activation (72 h) sera généré pour que le collaborateur choisisse son mot de passe.</p>
            <div className="flex justify-end">
              <button className="btn-primary" disabled={pending}>{pending && <Spinner className="size-4" />} Créer</button>
            </div>
          </form>
        )}

        {dialog?.type === "invite" && (
          <form
            className="space-y-3"
            action={async (form) => {
              const r = await run(() => api<{ link: string; email: string }>("/api/admin/invitations", { json: formValues(form) }));
              if (r) {
                setDialog({
                  type: "share",
                  link: r.link,
                  email: r.email,
                  message: "Vous êtes invité(e) sur CIS Connect, la messagerie interne de CIS Congo. Créez votre compte avec ce lien",
                });
              }
            }}
          >
            <p className="text-xs text-muted">
              Pour une personne qui n&apos;a pas encore de compte. Si elle en a déjà un, ajoutez-la directement au groupe depuis la liste des comptes.
            </p>
            <input name="email" type="email" className="input" placeholder="E-mail professionnel" required />
            <RoleDepartmentFields roles={grantable} departments={departments} />
            <select name="conversationId" className="input" defaultValue={inviteGroup ?? ""} key={groups.data ? "loaded" : "loading"} aria-label="Groupe à rejoindre">
              <option value="">Aucun groupe</option>
              {(groups.data ?? []).map((g) => (
                <option key={g.id} value={g.id}>Rejoindre le groupe : {g.title}</option>
              ))}
            </select>
            <p className="text-xs text-muted">L&apos;invitation est valable 7 jours. La personne renseigne son nom et son mot de passe, puis arrive directement dans le groupe choisi.</p>
            <div className="flex justify-end">
              <button className="btn-primary" disabled={pending}>{pending && <Spinner className="size-4" />} Générer l&apos;invitation</button>
            </div>
          </form>
        )}

        {dialog?.type === "edit" && (
          <form
            className="space-y-3"
            action={async (form) => {
              const ok = await run(() =>
                api(`/api/admin/users/${dialog.user.id}`, {
                  method: "PATCH",
                  json: { jobTitle: form.get("jobTitle") || null, departmentId: form.get("departmentId") || null, roles: form.getAll("roles") },
                }).then(() => true),
              );
              if (ok) setDialog(null);
            }}
          >
            <p className="text-sm font-medium">{dialog.user.firstName} {dialog.user.lastName}</p>
            <input name="jobTitle" className="input" placeholder="Fonction" defaultValue={dialog.user.jobTitle ?? ""} />
            <select name="departmentId" className="input" defaultValue={dialog.user.departmentId ?? ""}>
              <option value="">Sans service</option>
              {departments.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
            <fieldset className="space-y-1.5">
              <legend className="label">Rôles</legend>
              {roles.map((r) => {
                const locked = !grantable.some((g) => g.value === r.value);
                return (
                  <label key={r.value} className={`flex items-center gap-3 rounded-xl bg-panel px-3 py-2 text-sm ${locked ? "opacity-50" : ""}`}>
                    <input type="checkbox" name="roles" value={r.value} defaultChecked={dialog.user.roles.includes(r.value)} disabled={locked} className="size-4 accent-[var(--color-brand)]" />
                    {r.label}
                    {locked && dialog.user.roles.includes(r.value) && <input type="hidden" name="roles" value={r.value} />}
                  </label>
                );
              })}
            </fieldset>
            <div className="flex justify-end">
              <button className="btn-primary" disabled={pending}>{pending && <Spinner className="size-4" />} Enregistrer</button>
            </div>
          </form>
        )}
      </Modal>
      <AddToGroupDialog user={groupTarget} onClose={() => (setGroupTarget(null), users.reload())} />
    </div>
  );
}

function RoleDepartmentFields({ roles, departments }: { roles: Option[]; departments: Option[] }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <select name="role" className="input" defaultValue="COLLABORATOR" aria-label="Rôle">
        {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
      </select>
      <select name="departmentId" className="input" defaultValue="" aria-label="Service">
        <option value="">Sans service</option>
        {departments.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
      </select>
    </div>
  );
}
