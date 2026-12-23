"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { FormField, NewPasswordFields, newPasswordValidators, useFormValidation } from "@/ui/auth/form-fields";
import { personName } from "@/ui/auth/form-validation";
import { Alert, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";

export function AcceptInvitationForm({ token, email, minLength }: { token: string; email: string; minLength: number }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const form = useFormValidation({ firstName: personName("prénom"), lastName: personName("nom"), ...newPasswordValidators(minLength) });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!form.validate(event.currentTarget)) return;
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password"));
    setPending(true);
    try {
      const result = await api<{ redirectTo?: string }>("/api/auth/invitation", {
        json: { token, firstName: formData.get("firstName"), lastName: formData.get("lastName"), password },
      });
      setDone(true);
      // Session ouverte par le serveur : on rejoint directement le groupe d'invitation.
      window.location.href = result.redirectTo ?? "/";
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success">Votre compte est créé. Bienvenue sur CIS Connect ! Ouverture en cours…</Alert>
        <Link href="/" className="btn-primary w-full">Ouvrir CIS Connect</Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div>
        <label className="label">Adresse e-mail</label>
        <input className="input opacity-70" value={email} readOnly />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FormField form={form} name="firstName" label="Prénom">
          <input {...form.input("firstName")} required maxLength={80} autoComplete="given-name" />
        </FormField>
        <FormField form={form} name="lastName" label="Nom">
          <input {...form.input("lastName")} required maxLength={80} autoComplete="family-name" />
        </FormField>
      </div>
      <NewPasswordFields form={form} minLength={minLength} />
      {error && <Alert>{error}</Alert>}
      <button className="btn-primary w-full py-3" disabled={pending}>
        {pending ? <Spinner className="size-4" /> : <UserPlus className="size-4" />} Créer mon compte
      </button>
    </form>
  );
}
