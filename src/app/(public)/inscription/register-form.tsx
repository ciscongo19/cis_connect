"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Hourglass, UserPlus } from "lucide-react";
import { FormField, NewPasswordFields, newPasswordValidators, useFormValidation } from "@/ui/auth/form-fields";
import { personName, registrationEmail } from "@/ui/auth/form-validation";
import { Alert, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";

export function RegisterForm({ domains, requiresApproval, minLength }: { domains: string[]; requiresApproval: boolean; minLength: number }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const form = useFormValidation({
    firstName: personName("prénom"),
    lastName: personName("nom"),
    email: registrationEmail(domains),
    ...newPasswordValidators(minLength),
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!form.validate(event.currentTarget)) return;
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password"));
    setPending(true);
    try {
      const result = await api<{ status: "ACTIVE" | "PENDING"; redirectTo?: string }>("/api/auth/register", {
        json: { firstName: formData.get("firstName"), lastName: formData.get("lastName"), email: formData.get("email"), password },
      });
      if (result.status === "PENDING") return setWaiting(true);
      // Compte actif : la session est déjà ouverte par le serveur.
      window.location.href = result.redirectTo ?? "/";
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  if (waiting) {
    return (
      <div className="space-y-4 text-center">
        <span className="mx-auto inline-flex size-14 items-center justify-center rounded-2xl bg-amber/15 text-amber">
          <Hourglass className="size-6" />
        </span>
        <p className="font-medium">Compte créé, en attente de validation</p>
        <p className="text-sm text-muted">Un administrateur CIS doit valider votre compte. Vous pourrez ensuite vous connecter avec votre e-mail et votre mot de passe.</p>
        <Link href="/connexion" className="btn-ghost w-full">Retour à la connexion</Link>
      </div>
    );
  }

  const placeholder = domains.length ? `prenom.nom@${domains[0]}` : "prenom.nom@cis-congo.cg";

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <FormField form={form} name="firstName" label="Prénom">
          <input {...form.input("firstName")} required maxLength={80} autoComplete="given-name" />
        </FormField>
        <FormField form={form} name="lastName" label="Nom">
          <input {...form.input("lastName")} required maxLength={80} autoComplete="family-name" />
        </FormField>
      </div>
      <FormField form={form} name="email" label="Adresse e-mail (votre identifiant)" hint={domains.length > 0 ? `Adresses acceptées : ${domains.map((d) => `@${d}`).join(", ")}` : undefined}>
        <input {...form.input("email")} type="email" required autoComplete="email" placeholder={placeholder} />
      </FormField>
      <NewPasswordFields form={form} minLength={minLength} />
      {requiresApproval && <Alert tone="info">Votre compte sera activé après validation par un administrateur.</Alert>}
      {error && <Alert>{error}</Alert>}
      <button className="btn-primary w-full py-3" disabled={pending}>
        {pending ? <Spinner className="size-4" /> : <UserPlus className="size-4" />} Créer mon compte
      </button>
    </form>
  );
}
