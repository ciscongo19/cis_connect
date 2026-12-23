"use client";

import { useState, type ReactNode } from "react";
import {
  Bell,
  CircleDot,
  KeyRound,
  LogOut,
  Mail,
  MinusCircle,
  Monitor,
  Moon,
  Phone,
  Save,
  ShieldCheck,
  Smartphone,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { AVATAR_COLORS } from "@/modules/identity/domain/value-objects";
import { isRoleCode, ROLE_LABELS } from "@/shared/domain/access";
import { Avatar } from "@/ui/components/avatar";
import { Alert, Skeleton, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";
import { formatDateTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useRealtime } from "@/ui/realtime/realtime-provider";
import { InstallApp, PushDeviceToggle } from "@/ui/pwa/push-and-install";
import { logout } from "@/ui/shell/app-shell";
import { AvatarEditor } from "./avatar-editor";

interface Profile {
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  jobTitle: string | null;
  phone: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  presenceMode: "AUTO" | "AWAY" | "DND";
  pushEnabled: boolean;
  pushPreview: boolean;
  roles: string[];
}

interface SessionItem {
  id: string;
  userAgent: string | null;
  ip: string | null;
  lastUsedAt: string;
  createdAt: string;
  current: boolean;
}

type Tab = "profile" | "notifications" | "security" | "app";

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profil", icon: UserRound },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "security", label: "Sécurité", icon: ShieldCheck },
  { id: "app", label: "Application", icon: Smartphone },
];

const PRESENCE: { value: Profile["presenceMode"]; label: string; hint: string; icon: LucideIcon; tone: string }[] = [
  { value: "AUTO", label: "Automatique", hint: "En ligne quand l'application est ouverte", icon: CircleDot, tone: "text-success" },
  { value: "AWAY", label: "Absent", hint: "Vous apparaissez absent pour vos collègues", icon: Moon, tone: "text-amber" },
  { value: "DND", label: "Ne pas déranger", hint: "Aucune notification push n'est envoyée", icon: MinusCircle, tone: "text-danger" },
];

function Card({ title, description, icon: Icon, children, className = "" }: { title: string; description?: string; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <section className={`panel p-5 md:p-6 ${className}`}>
      <div className="mb-5 flex items-start gap-3">
        {Icon && (
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Icon className="size-[18px]" />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Feedback({ state }: { state: { ok?: string; error?: string } }) {
  if (state.error) return <Alert>{state.error}</Alert>;
  if (state.ok) return <Alert tone="success">{state.ok}</Alert>;
  return null;
}

/** Interrupteur accessible (role="switch"). */
function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (value: boolean) => void; label: string; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-2xl bg-panel px-4 py-3.5 text-left transition hover:bg-hover"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </span>
      <span className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-brand-gradient" : "bg-line-strong"}`}>
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

export function ProfileView({ minPasswordLength }: { minPasswordLength: number }) {
  const { socket } = useRealtime();
  const { data: profile, reload } = useApi<Profile>("/api/me/profile");
  const { data: sessions, reload: reloadSessions } = useApi<SessionItem[]>("/api/me/sessions");
  const [tab, setTab] = useState<Tab>("profile");
  const [profileState, setProfileState] = useState<{ ok?: string; error?: string }>({});
  const [passwordState, setPasswordState] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [color, setColor] = useState<string | null>(null);

  if (!profile) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-44" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  const name = `${profile.firstName} ${profile.lastName}`.trim();
  const currentColor = color ?? profile.avatarColor;
  const presence = PRESENCE.find((p) => p.value === profile.presenceMode) ?? PRESENCE[0];

  const saveProfile = async (form: FormData) => {
    setBusy(true);
    setProfileState({});
    try {
      await api("/api/me/profile", {
        method: "PATCH",
        json: { firstName: form.get("firstName"), lastName: form.get("lastName"), jobTitle: form.get("jobTitle"), phone: form.get("phone"), avatarColor: currentColor },
      });
      setProfileState({ ok: "Profil mis à jour." });
      reload();
    } catch (e) {
      setProfileState({ error: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const savePreferences = async (prefs: Partial<Pick<Profile, "presenceMode" | "pushEnabled" | "pushPreview">>) => {
    await api("/api/me/preferences", { method: "PATCH", json: prefs }).catch(() => {});
    if (prefs.presenceMode) socket?.emit("presence:refresh");
    reload();
  };

  const changePassword = async (form: FormData) => {
    if (form.get("newPassword") !== form.get("confirm")) return setPasswordState({ error: "Les deux mots de passe ne correspondent pas." });
    setBusy(true);
    setPasswordState({});
    try {
      await api("/api/me/password", { json: { currentPassword: form.get("currentPassword"), newPassword: form.get("newPassword") } });
      setPasswordState({ ok: "Mot de passe modifié. Vos autres sessions ont été déconnectées." });
      reloadSessions();
    } catch (e) {
      setPasswordState({ error: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-6">
      {/* En-tête du profil */}
      <section className="panel overflow-hidden">
        <div className="bg-brand-gradient relative h-24 md:h-28">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_15%_20%,rgb(255_255_255/0.25),transparent_45%)]" />
        </div>
        <div className="flex flex-col gap-3 px-5 pb-5 md:flex-row md:items-start md:gap-5 md:px-6">
          <div className="relative z-10 -mt-12 w-fit shrink-0 rounded-full bg-surface shadow-lg ring-4 ring-surface">
            <Avatar name={name} color={currentColor} src={profile.avatarUrl} size="xl" />
          </div>
          <div className="min-w-0 flex-1 md:pt-3">
            <h2 className="truncate text-xl font-semibold">{name}</h2>
            <p className="truncate text-sm text-muted">
              {profile.jobTitle ? `${profile.jobTitle} · ` : ""}@{profile.username}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {profile.roles.map((r) => (
                <span key={r} className="chip bg-brand-soft text-brand">{isRoleCode(r) ? ROLE_LABELS[r] : r}</span>
              ))}
              <span className="chip bg-panel text-soft">
                <presence.icon className={`size-3 ${presence.tone}`} /> {presence.label}
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-1 text-xs text-muted md:items-end md:pt-4">
            <span className="inline-flex items-center gap-1.5"><Mail className="size-3.5" /> {profile.email}</span>
            {profile.phone && <span className="inline-flex items-center gap-1.5"><Phone className="size-3.5" /> {profile.phone}</span>}
          </div>
        </div>
      </section>

      {/* Onglets */}
      <nav className="grid grid-cols-4 gap-1 rounded-2xl bg-surface p-1 sm:flex" role="tablist" aria-label="Sections du profil">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] transition sm:flex-1 sm:flex-row sm:justify-center sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm ${tab === t.id ? "bg-brand-gradient font-medium text-white shadow-sm" : "text-muted hover:bg-hover hover:text-ink"}`}
          >
            <t.icon className="size-4 shrink-0" /> <span className="max-w-full truncate">{t.label}</span>
          </button>
        ))}
      </nav>

      {tab === "profile" && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <Card title="Photo de profil" description="Visible par vos collègues dans les discussions et l'annuaire." icon={UserRound}>
            <div className="space-y-5">
              <AvatarEditor name={name} color={currentColor} avatarUrl={profile.avatarUrl} onChange={reload} />
              <div>
                <p className="label">{profile.avatarUrl ? "Couleur de secours (si la photo est indisponible)" : "Couleur de l'avatar"}</p>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Couleur de l'avatar">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={currentColor === c}
                      onClick={() => setColor(c)}
                      className={`size-8 rounded-xl transition hover:scale-110 ${currentColor === c ? "ring-2 ring-ink ring-offset-2 ring-offset-surface" : ""}`}
                      style={{ background: c }}
                      aria-label={c}
                    />
                  ))}
                </div>
                {color && color !== profile.avatarColor && <p className="mt-2 text-xs text-muted">Pensez à enregistrer vos informations pour appliquer la couleur.</p>}
              </div>
            </div>
          </Card>

          <Card title="Informations personnelles" description="Ces informations apparaissent dans l'annuaire de vos groupes." icon={Mail}>
            <form action={saveProfile} className="space-y-4">
              <Feedback state={profileState} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="firstName">Prénom</label>
                  <input id="firstName" name="firstName" className="input" defaultValue={profile.firstName} required maxLength={80} />
                </div>
                <div>
                  <label className="label" htmlFor="lastName">Nom</label>
                  <input id="lastName" name="lastName" className="input" defaultValue={profile.lastName} required maxLength={80} />
                </div>
                <div>
                  <label className="label" htmlFor="jobTitle">Fonction</label>
                  <input id="jobTitle" name="jobTitle" className="input" defaultValue={profile.jobTitle ?? ""} maxLength={120} placeholder="Ex. Comptable" />
                </div>
                <div>
                  <label className="label" htmlFor="phone">Téléphone</label>
                  <input id="phone" name="phone" className="input" defaultValue={profile.phone ?? ""} maxLength={40} inputMode="tel" placeholder="+242 …" />
                </div>
                <div>
                  <label className="label" htmlFor="email">E-mail (identifiant de connexion)</label>
                  <input id="email" className="input cursor-not-allowed opacity-70" value={profile.email} readOnly />
                </div>
                <div>
                  <label className="label" htmlFor="username">Identifiant de mention</label>
                  <input id="username" className="input cursor-not-allowed opacity-70" value={`@${profile.username}`} readOnly />
                </div>
              </div>
              <div className="flex justify-end border-t border-line pt-4">
                <button className="btn-primary" disabled={busy}>
                  {busy ? <Spinner className="size-4" /> : <Save className="size-4" />} Enregistrer
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {tab === "notifications" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Statut de présence" description="Indicatif : il ne garantit pas la disponibilité réelle." icon={CircleDot}>
            <div className="space-y-2" role="radiogroup" aria-label="Statut de présence">
              {PRESENCE.map((p) => {
                const selected = profile.presenceMode === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => savePreferences({ presenceMode: p.value })}
                    className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition ${selected ? "bg-brand-gradient-soft ring-2 ring-brand" : "bg-panel hover:bg-hover"}`}
                  >
                    <p.icon className={`size-5 shrink-0 ${p.tone}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{p.label}</span>
                      <span className="block text-xs text-muted">{p.hint}</span>
                    </span>
                    <span className={`inline-flex size-5 items-center justify-center rounded-full border-2 ${selected ? "border-brand" : "border-line-strong"}`}>
                      {selected && <span className="bg-brand-gradient size-2.5 rounded-full" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card title="Notifications" description="Alertes des nouveaux messages, mentions et annonces." icon={Bell}>
            <div className="space-y-2.5">
              <Toggle checked={profile.pushEnabled} onChange={(v) => savePreferences({ pushEnabled: v })} label="Recevoir les notifications push" hint="Sur les appareils où vous les avez activées." />
              <Toggle
                checked={profile.pushPreview}
                onChange={(v) => savePreferences({ pushPreview: v })}
                label="Afficher un aperçu du message"
                hint="Désactivé : rien de confidentiel n'apparaît sur l'écran verrouillé."
              />
              <div className="rounded-2xl border border-dashed border-line-strong px-4 py-3.5">
                <p className="mb-2 text-xs font-medium text-muted">Cet appareil</p>
                <PushDeviceToggle />
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === "security" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Mot de passe" description={`${minPasswordLength} caractères minimum, avec au moins une lettre et un chiffre.`} icon={KeyRound}>
            <form action={changePassword} className="space-y-3">
              <Feedback state={passwordState} />
              <div>
                <label className="label" htmlFor="currentPassword">Mot de passe actuel</label>
                <input id="currentPassword" name="currentPassword" type="password" className="input" autoComplete="current-password" required />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="newPassword">Nouveau mot de passe</label>
                  <input id="newPassword" name="newPassword" type="password" className="input" autoComplete="new-password" minLength={minPasswordLength} required />
                </div>
                <div>
                  <label className="label" htmlFor="confirm">Confirmation</label>
                  <input id="confirm" name="confirm" type="password" className="input" autoComplete="new-password" required />
                </div>
              </div>
              <p className="text-xs text-muted">Vos autres sessions seront déconnectées après le changement.</p>
              <div className="flex justify-end border-t border-line pt-4">
                <button className="btn-primary" disabled={busy}>
                  {busy ? <Spinner className="size-4" /> : <KeyRound className="size-4" />} Modifier le mot de passe
                </button>
              </div>
            </form>
          </Card>

          <Card title="Sessions actives" description="Révoquez une session en cas de perte ou de vol d'un appareil." icon={Monitor}>
            {sessions === null ? (
              <Skeleton className="h-24" />
            ) : (
              <ul className="-mr-1 max-h-[26rem] space-y-2 overflow-y-auto pr-1">
                {sessions.map((s) => {
                  const mobile = /mobile|android|iphone/i.test(s.userAgent ?? "");
                  const Icon = mobile ? Smartphone : Monitor;
                  return (
                    <li key={s.id} className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${s.current ? "bg-brand-gradient-soft ring-1 ring-brand/30" : "bg-panel"}`}>
                      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-elevated text-muted">
                        <Icon className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-sm font-medium">
                          <span className="truncate">{s.userAgent?.match(/(Edg|Chrome|Firefox|Safari)\/[\d.]+/)?.[0] ?? "Navigateur"}</span>
                          {s.current && <span className="chip shrink-0 bg-success/15 text-success">Cet appareil</span>}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {s.ip ?? "IP inconnue"} · actif {formatDateTime(s.lastUsedAt)}
                        </span>
                      </span>
                      {s.current ? (
                        <button className="btn-ghost shrink-0 px-3 py-2 text-xs" onClick={logout} title="Se déconnecter">
                          <LogOut className="size-4" /> <span className="hidden sm:inline">Déconnexion</span>
                        </button>
                      ) : (
                        <button className="btn-danger shrink-0 px-3 py-2 text-xs" onClick={() => api(`/api/me/sessions/${s.id}`, { method: "DELETE" }).then(reloadSessions)}>
                          Révoquer
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "app" && (
        <Card title="Application mobile" description="CIS Connect s'installe comme une application sur Android, iOS et ordinateur." icon={Smartphone} className="h-fit">
          <InstallApp />
        </Card>
      )}
    </div>
  );
}
