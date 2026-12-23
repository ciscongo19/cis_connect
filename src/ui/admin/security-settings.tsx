"use client";

import { useState, type ReactNode } from "react";
import { Save } from "lucide-react";
import type { PlatformSettings } from "@/modules/organization/domain/platform-settings";
import { Alert, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}

export function SecuritySettings({ initial }: { initial: PlatformSettings }) {
  const [settings, setSettings] = useState(initial);
  const [state, setState] = useState<{ ok?: string; error?: string }>({});
  const [pending, setPending] = useState(false);

  const num = (key: keyof PlatformSettings) => ({
    type: "number" as const,
    className: "input",
    value: (settings[key] as number | null) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setSettings({ ...settings, [key]: e.target.value === "" ? null : Number(e.target.value) }),
  });

  const save = async () => {
    setPending(true);
    setState({});
    try {
      setSettings(await api<PlatformSettings>("/api/admin/settings", { method: "PUT", json: settings }));
      setState({ ok: "Paramètres enregistrés et journalisés." });
    } catch (e) {
      setState({ error: errorMessage(e) });
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert tone="success">{state.ok}</Alert>}

      {/* Pleine largeur : deux colonnes de même hauteur, puis les fichiers sur toute la largeur. */}
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-4">
      <section className="panel grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Entreprise</h2>
        <Field label="Nom de l'entreprise">
          <input className="input" value={settings.companyName} onChange={(e) => setSettings({ ...settings, companyName: e.target.value })} />
        </Field>
        <Field label="Message de maintenance" hint="Laisser vide si aucune maintenance n'est prévue.">
          <input className="input" value={settings.maintenanceMessage ?? ""} onChange={(e) => setSettings({ ...settings, maintenanceMessage: e.target.value || null })} />
        </Field>
      </section>

      <section className="panel grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Authentification et sessions</h2>
        <Field label="Longueur minimale du mot de passe"><input {...num("passwordMinLength")} min={8} max={64} /></Field>
        <Field label="Durée d'une session (heures)"><input {...num("sessionTtlHours")} min={1} max={720} /></Field>
        <Field label="Échecs avant verrouillage"><input {...num("maxFailedLogins")} min={3} max={20} /></Field>
        <Field label="Durée du verrouillage (minutes)"><input {...num("lockoutMinutes")} min={1} max={1440} /></Field>
      </section>
        </div>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="font-semibold">Inscription des collaborateurs</h2>
        <label className="flex items-center justify-between gap-3 rounded-xl bg-panel px-3.5 py-3 text-sm">
          <span>
            Lien « Créer un compte » sur la page de connexion
            <span className="block text-xs text-muted">Désactivé : seuls les comptes créés ou invités par l&apos;administration existent.</span>
          </span>
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={settings.selfRegistration} onChange={(e) => setSettings({ ...settings, selfRegistration: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl bg-panel px-3.5 py-3 text-sm">
          <span>
            Validation par un administrateur
            <span className="block text-xs text-muted">Le compte reste « en attente » jusqu&apos;à validation (page Utilisateurs).</span>
          </span>
          <input type="checkbox" disabled={!settings.selfRegistration} className="size-4 accent-[var(--color-brand)]" checked={settings.registrationRequiresApproval} onChange={(e) => setSettings({ ...settings, registrationRequiresApproval: e.target.checked })} />
        </label>
        <Field label="Domaines e-mail autorisés" hint="Ex. : cis-congo.cg — vide = toute adresse. Fortement recommandé si l'application est accessible sur Internet.">
          <input
            className="input"
            disabled={!settings.selfRegistration}
            value={settings.registrationEmailDomains.join(", ")}
            onChange={(e) => setSettings({ ...settings, registrationEmailDomains: e.target.value.split(",").map((x) => x.trim().toLowerCase().replace(/^@/, "")).filter(Boolean) })}
          />
        </Field>
      </section>
      </div>

      <section className="panel grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-4">
        <h2 className="font-semibold sm:col-span-full">Fichiers et conservation</h2>
        <Field label="Taille maximale d'un fichier (Mo)"><input {...num("maxFileSizeMb")} min={1} max={100} /></Field>
        <Field label="Quota de stockage total (Mo)"><input {...num("storageQuotaMb")} min={100} /></Field>
        <Field label="Conservation des messages (jours)" hint="Vide = sans limite prédéfinie, selon la politique interne de CIS.">
          <input {...num("retentionDays")} min={30} />
        </Field>
        <Field label="Modification d'un message (minutes)"><input {...num("messageEditWindowMinutes")} min={0} max={1440} /></Field>
        <div className="sm:col-span-full">
          <Field label="Extensions autorisées" hint="Séparées par des virgules. Le contenu réel du fichier est vérifié côté serveur.">
            <input
              className="input"
              value={settings.allowedExtensions.join(", ")}
              onChange={(e) => setSettings({ ...settings, allowedExtensions: e.target.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean) })}
            />
          </Field>
        </div>
      </section>

      <div className="flex justify-end">
        <button className="btn-primary" onClick={save} disabled={pending}>
          {pending ? <Spinner className="size-4" /> : <Save className="size-4" />} Enregistrer les paramètres
        </button>
      </div>
    </div>
  );
}
