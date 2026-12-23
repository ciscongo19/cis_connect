"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { FormField, useFormValidation } from "@/ui/auth/form-fields";
import { loginEmail, loginPassword } from "@/ui/auth/form-validation";
import { Alert, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";

export function LoginForm() {
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(params.get("expire") ? "Votre session a expiré ou a été révoquée. Reconnectez-vous." : null);
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const form = useFormValidation({ email: loginEmail, password: loginPassword });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!form.validate(event.currentTarget)) return;
    const formData = new FormData(event.currentTarget);
    setPending(true);
    try {
      await api("/api/auth/login", { json: { email: formData.get("email"), password: formData.get("password") } });
      const next = params.get("next");
      window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
    } catch (e) {
      setError(errorMessage(e));
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <FormField form={form} name="email" label="Adresse e-mail professionnelle">
        <input {...form.input("email")} type="email" autoComplete="username" required placeholder="prenom.nom@cis-congo.cg" />
      </FormField>
      <FormField form={form} name="password" label="Mot de passe">
        <div className="relative">
          <input {...form.input("password")} type={showPassword ? "text" : "password"} autoComplete="current-password" required className={`${form.input("password").className} pr-11`} />
          <button type="button" onClick={() => setShowPassword((s) => !s)} className="absolute top-1/2 right-2 -translate-y-1/2 p-1.5 text-faint hover:text-ink" aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}>
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </FormField>
      <button className="btn-primary w-full py-3" disabled={pending}>
        {pending ? <Spinner className="size-4" /> : <LogIn className="size-4" />} Se connecter
      </button>
    </form>
  );
}
