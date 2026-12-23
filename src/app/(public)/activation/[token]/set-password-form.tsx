"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { NewPasswordFields, newPasswordValidators, useFormValidation } from "@/ui/auth/form-fields";
import { Alert, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";

export function SetPasswordForm({ token, minLength }: { token: string; minLength: number }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const form = useFormValidation(newPasswordValidators(minLength));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!form.validate(event.currentTarget)) return;
    const password = String(new FormData(event.currentTarget).get("password"));
    setPending(true);
    try {
      await api("/api/auth/activate", { json: { token, password } });
      setDone(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success">Votre mot de passe est enregistré. Vous pouvez vous connecter.</Alert>
        <Link href="/connexion" className="btn-primary w-full">Se connecter</Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <NewPasswordFields form={form} minLength={minLength} label="Nouveau mot de passe" />
      <button className="btn-primary w-full py-3" disabled={pending}>
        {pending ? <Spinner className="size-4" /> : <KeyRound className="size-4" />} Enregistrer
      </button>
    </form>
  );
}
