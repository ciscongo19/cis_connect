"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Lock, Minus, Plus, RotateCcw, Search, ShieldCheck, SlidersHorizontal, UserCog, X } from "lucide-react";
import { PERMISSION_MODULES, PRIVILEGED_PERMISSIONS, PRIVILEGED_ROLES, type PermissionModule } from "@/shared/domain/access";
import { Avatar } from "@/ui/components/avatar";
import { Alert, EmptyState, Spinner } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";

type Effect = "GRANT" | "DENY";
type Choice = Effect | "ROLE";

interface Override {
  permission: string;
  effect: Effect;
}

interface PermissionUser {
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl: string | null;
  roles: string[];
}

interface Matrix {
  roles: { code: string; label: string }[];
  permissions: { code: string; description: string; roles: string[] }[];
}

const CHOICES: { value: Choice; label: string; icon: typeof Check }[] = [
  { value: "ROLE", label: "Rôle", icon: RotateCcw },
  { value: "GRANT", label: "Accorder", icon: Check },
  { value: "DENY", label: "Retirer", icon: X },
];

const MODULE_ACTIONS: { value: Choice; label: string }[] = [
  { value: "GRANT", label: "Tout accorder" },
  { value: "DENY", label: "Tout retirer" },
  { value: "ROLE", label: "Selon le rôle" },
];

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function UserPermissions({
  matrix,
  users,
  assignments,
  viewer,
}: {
  matrix: Matrix;
  users: PermissionUser[];
  assignments: { userId: string; overrides: Override[] }[];
  viewer: { id: string; permissions: string[]; canManageAdmins: boolean };
}) {
  const router = useRouter();
  const params = useSearchParams();
  const overridesOf = (userId: string) => assignments.find((a) => a.userId === userId)?.overrides ?? [];
  const toEditing = (userId: string) => ({ userId, overrides: new Map<string, Effect>(overridesOf(userId).map((o) => [o.permission, o.effect])) });

  // Ouverture directe depuis la page Utilisateurs (?user=…).
  const [editing, setEditing] = useState<{ userId: string; overrides: Map<string, Effect> } | null>(() => {
    const requested = params.get("user");
    return requested && requested !== viewer.id && users.some((u) => u.id === requested) ? toEditing(requested) : null;
  });
  const [query, setQuery] = useState("");
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const roleLabel = (code: string) => matrix.roles.find((r) => r.code === code)?.label ?? code;
  const describe = (code: string) => matrix.permissions.find((p) => p.code === code)?.description ?? code;
  const rolesFor = (code: string) => matrix.permissions.find((p) => p.code === code)?.roles ?? [];
  const target = editing ? users.find((u) => u.id === editing.userId) : undefined;

  const listed = useMemo(() => {
    const q = fold(query.trim());
    return users
      .filter((u) => !onlyCustom || assignments.some((a) => a.userId === u.id))
      .filter((u) => !q || fold(u.name).includes(q) || u.roles.some((r) => fold(roleLabel(r)).includes(q)));
    // roleLabel ne dépend que de matrix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, assignments, onlyCustom, query, matrix]);

  /** Compte à rôle sensible : seul un superadministrateur peut en modifier les permissions. */
  const accountLocked = (u: PermissionUser) => !viewer.canManageAdmins && u.roles.some((r) => (PRIVILEGED_ROLES as string[]).includes(r));

  const open = (userId: string) => {
    setError(null);
    setEditing(toEditing(userId));
  };

  const choose = (permission: string, value: Choice) => {
    if (!editing) return;
    const overrides = new Map(editing.overrides);
    if (value === "ROLE") overrides.delete(permission);
    else overrides.set(permission, value);
    setEditing({ ...editing, overrides });
  };

  /** Raison pour laquelle le choix est interdit à l'administrateur courant (null = autorisé). */
  const lockReason = (permission: string, value: Choice, current: Effect | undefined) => {
    if ((current ?? "ROLE") === value) return null;
    if ((PRIVILEGED_PERMISSIONS as string[]).includes(permission) && !viewer.canManageAdmins) return "Réservé aux superadministrateurs";
    if (value === "GRANT" && !viewer.permissions.includes(permission)) return "Vous ne détenez pas cette permission";
    return null;
  };

  /** Applique un choix à tout un module ; les permissions que l'on n'a pas le droit de changer restent telles quelles. */
  const applyToModule = (module: PermissionModule, value: Choice) => {
    if (!editing) return;
    const overrides = new Map(editing.overrides);
    for (const { code } of module.permissions) {
      if (lockReason(code, value, overrides.get(code))) continue;
      if (value === "ROLE") overrides.delete(code);
      else overrides.set(code, value);
    }
    setEditing({ ...editing, overrides });
  };

  const save = async () => {
    if (!editing) return;
    setError(null);
    setPending(true);
    try {
      const overrides = [...editing.overrides].map(([permission, effect]) => ({ permission, effect }));
      await api(`/api/admin/users/${editing.userId}/permissions`, { method: "PUT", json: { overrides } });
      setEditing(null);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  const isAllowed = (code: string) => {
    const override = editing?.overrides.get(code);
    return override ? override === "GRANT" : rolesFor(code).some((r) => target?.roles.includes(r));
  };

  const allCodes = PERMISSION_MODULES.flatMap((m) => m.permissions.map((p) => p.code));
  const allowedCount = allCodes.filter(isAllowed).length;
  const overrideValues = [...(editing?.overrides.values() ?? [])];
  const grantedCount = overrideValues.filter((e) => e === "GRANT").length;
  const deniedCount = overrideValues.filter((e) => e === "DENY").length;

  /** Choix Rôle / Accorder / Retirer d'une permission (tableau sur ordinateur, cartes sur mobile). */
  const segmented = (code: string, description: string, current: Effect | undefined, className: string) => (
    <div className={`flex rounded-xl bg-canvas p-1 ring-1 ring-line ${className}`} role="radiogroup" aria-label={description}>
      {CHOICES.map((c) => {
        const selected = (current ?? "ROLE") === c.value;
        const locked = lockReason(code, c.value, current);
        const Icon = locked ? Lock : c.icon;
        const tone = selected
          ? c.value === "GRANT"
            ? "bg-success text-white shadow-sm"
            : c.value === "DENY"
              ? "bg-danger text-white shadow-sm"
              : "bg-elevated text-ink shadow-sm ring-1 ring-line-strong"
          : locked
            ? "cursor-not-allowed text-muted/70"
            : "text-soft hover:bg-hover hover:text-ink";
        return (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={locked !== null}
            title={locked ?? undefined}
            onClick={() => choose(code, c.value)}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${tone}`}
          >
            <Icon className="size-3.5" /> {c.label}
          </button>
        );
      })}
    </div>
  );

  const resultChip = (allowed: boolean, className = "") => (
    <span className={`chip py-1 ${allowed ? "bg-success/15 text-success" : "bg-danger/10 text-danger/90"} ${className}`}>
      {allowed ? <Check className="size-3" /> : <X className="size-3" />} {allowed ? "Autorisé" : "Refusé"}
    </span>
  );

  /** En-tête d'un module : nom, permissions autorisées et actions groupées. */
  const moduleHeader = (module: PermissionModule) => {
    const allowed = module.permissions.filter((p) => isAllowed(p.code)).length;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-48 flex-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            {module.label}
            <span className="chip bg-elevated py-0.5 text-[11px] font-medium text-soft">{allowed}/{module.permissions.length}</span>
          </p>
          <p className="text-xs font-normal text-muted">{module.description}</p>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label={`Actions sur le module ${module.label}`}>
          {MODULE_ACTIONS.map((action) => (
            <button
              key={action.value}
              type="button"
              onClick={() => applyToModule(module, action.value)}
              className="rounded-lg px-2 py-1 text-xs font-medium text-soft ring-1 ring-line transition hover:bg-hover hover:text-ink"
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div>
      <p className="mb-4 text-sm text-muted">Accordez ou retirez une fonction à n&apos;importe quel utilisateur, module par module, indépendamment de son rôle.</p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input className="input bg-surface pl-9" placeholder="Rechercher un utilisateur ou un rôle…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Rechercher un utilisateur" />
        </label>
        <button type="button" aria-pressed={onlyCustom} onClick={() => setOnlyCustom((v) => !v)} className={`btn ${onlyCustom ? "bg-brand-soft text-brand" : "btn-ghost"}`}>
          <SlidersHorizontal className="size-4" /> Personnalisés uniquement
        </button>
      </div>

      {listed.length === 0 ? (
        <div className="panel">
          <EmptyState icon={UserCog} title="Aucun utilisateur" text={onlyCustom ? "Tous les utilisateurs suivent les permissions de leur rôle." : "Aucun résultat pour cette recherche."} />
        </div>
      ) : (
        <ul className="panel divide-y divide-line">
          {listed.map((u) => {
            const overrides = overridesOf(u.id);
            const self = u.id === viewer.id;
            const locked = accountLocked(u);
            return (
              <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <Avatar name={u.name} color={u.avatarColor} src={u.avatarUrl} size="sm" />
                <div className="min-w-40 flex-1">
                  <p className="font-medium">{u.name}</p>
                  <p className="text-xs text-muted">{u.roles.map(roleLabel).join(", ")}</p>
                </div>
                <div className="flex min-w-0 flex-[2] basis-64 flex-wrap gap-1.5">
                  {overrides.length === 0 ? (
                    <span className="text-xs text-faint">Permissions du rôle</span>
                  ) : (
                    overrides.map((o) => (
                      <span key={o.permission} title={o.permission} className={`chip ${o.effect === "GRANT" ? "bg-success/15 text-success" : "bg-danger/15 text-danger"}`}>
                        {o.effect === "GRANT" ? <Plus className="size-3" /> : <Minus className="size-3" />} {describe(o.permission)}
                      </span>
                    ))
                  )}
                </div>
                {self ? (
                  <span className="w-[5.5rem] text-right text-xs text-muted" title="Vous ne pouvez pas modifier vos propres permissions.">Vous</span>
                ) : locked ? (
                  <span className="inline-flex w-[5.5rem] items-center justify-end gap-1 text-xs text-muted" title="Compte à rôle sensible : réservé aux superadministrateurs.">
                    <Lock className="size-3.5" /> Réservé
                  </span>
                ) : (
                  <button className="btn-ghost w-[5.5rem] py-1.5 text-xs" onClick={() => open(u.id)} aria-label={`Gérer les permissions de ${u.name}`}>
                    <SlidersHorizontal className="size-3.5" /> Gérer
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={editing !== null && target !== undefined}
        onClose={() => setEditing(null)}
        title={target ? `Permissions de ${target.name}` : "Permissions"}
        wide="xl"
        footer={
          editing && (
            <>
              <p className="mr-auto hidden items-center gap-1.5 self-center text-xs text-muted sm:flex">
                <ShieldCheck className="size-3.5 text-success" /> Effet immédiat, tracé dans le journal d&apos;audit.
              </p>
              <button className="btn-ghost" onClick={() => setEditing(null)}>Annuler</button>
              <button className="btn-primary" onClick={save} disabled={!target || pending}>
                {pending && <Spinner className="size-4" />} Enregistrer
              </button>
            </>
          )
        }
      >
        {editing && target && (
          <div className="space-y-4">
            {error && <Alert>{error}</Alert>}

            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-panel p-3">
              <Avatar name={target.name} color={target.avatarColor} src={target.avatarUrl} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{target.name}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {target.roles.map((r) => (
                    <span key={r} className="chip bg-brand-soft text-brand">{roleLabel(r)}</span>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="chip bg-elevated py-1 text-soft">{allowedCount}/{allCodes.length} autorisées</span>
                {grantedCount > 0 && <span className="chip bg-success/15 py-1 text-success"><Plus className="size-3" /> {grantedCount} accordée{grantedCount > 1 ? "s" : ""}</span>}
                {deniedCount > 0 && <span className="chip bg-danger/15 py-1 text-danger"><Minus className="size-3" /> {deniedCount} retirée{deniedCount > 1 ? "s" : ""}</span>}
                {editing.overrides.size > 0 && (
                  <button type="button" className="chip py-1 text-muted ring-1 ring-line hover:text-ink" onClick={() => setEditing({ ...editing, overrides: new Map() })}>
                    <RotateCcw className="size-3" /> Tout remettre selon le rôle
                  </button>
                )}
              </div>
            </div>

            <div className="hidden overflow-x-auto rounded-2xl border border-line sm:block">
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-left text-[11px] tracking-wide text-muted uppercase">
                    <th className="sticky top-0 z-10 border-b border-line bg-elevated px-4 py-3 font-semibold">Permission</th>
                    <th className="sticky top-0 z-10 w-24 border-b border-l border-line bg-elevated px-3 py-3 text-center font-semibold">Par le rôle</th>
                    <th className="sticky top-0 z-10 w-[17rem] border-b border-l border-line bg-elevated px-3 py-3 text-center font-semibold">Personnalisation</th>
                    <th className="sticky top-0 z-10 w-28 border-b border-l border-line bg-elevated px-3 py-3 text-center font-semibold">Résultat</th>
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_MODULES.map((module) => (
                    <Fragment key={module.id}>
                      <tr>
                        <td colSpan={4} className="border-b border-line bg-panel px-4 py-2.5">
                          {moduleHeader(module)}
                        </td>
                      </tr>
                      {module.permissions.map((p) => {
                        const current = editing.overrides.get(p.code);
                        const fromRole = rolesFor(p.code).some((r) => target.roles.includes(r));
                        return (
                          <tr key={p.code} className={`transition-colors hover:bg-hover/40 ${current ? "bg-brand-soft/40" : ""}`}>
                            <td className={`border-b border-line px-4 py-3 ${current ? "shadow-[inset_3px_0_0_var(--color-brand)]" : ""}`}>
                              <p className="font-medium text-ink">{p.description}</p>
                              <p className="mt-0.5 font-mono text-[11px] text-muted">{p.code}</p>
                            </td>
                            <td className="border-b border-l border-line px-3 py-3 text-center">
                              {fromRole ? <Check className="mx-auto size-4 text-success" aria-label="Accordée par le rôle" /> : <span className="text-muted" aria-label="Non accordée par le rôle">—</span>}
                            </td>
                            <td className="border-b border-l border-line px-3 py-2.5">{segmented(p.code, p.description, current, "mx-auto w-fit")}</td>
                            <td className="border-b border-l border-line px-3 py-3 text-center">{resultChip(isAllowed(p.code))}</td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-4 sm:hidden">
              {PERMISSION_MODULES.map((module) => (
                <section key={module.id}>
                  <div className="mb-2 px-1">{moduleHeader(module)}</div>
                  <ul className="overflow-hidden rounded-2xl border border-line">
                    {module.permissions.map((p) => {
                      const current = editing.overrides.get(p.code);
                      const fromRole = rolesFor(p.code).some((r) => target.roles.includes(r));
                      return (
                        <li key={p.code} className={`space-y-2.5 border-b border-line p-3 last:border-b-0 ${current ? "bg-brand-soft/40 shadow-[inset_3px_0_0_var(--color-brand)]" : ""}`}>
                          <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium">{p.description}</p>
                              <p className="mt-0.5 text-[11px] text-muted">
                                <span className="font-mono">{p.code}</span> · rôle : {fromRole ? "oui" : "non"}
                              </p>
                            </div>
                            {resultChip(isAllowed(p.code), "shrink-0")}
                          </div>
                          {segmented(p.code, p.description, current, "w-full")}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>

            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1"><RotateCcw className="size-3" /> Rôle : la permission suit le rôle</span>
              <span className="inline-flex items-center gap-1"><Check className="size-3 text-success" /> Accorder : en plus du rôle</span>
              <span className="inline-flex items-center gap-1"><X className="size-3 text-danger" /> Retirer : malgré le rôle</span>
              <span className="inline-flex items-center gap-1"><Lock className="size-3" /> Non modifiable par vous</span>
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
