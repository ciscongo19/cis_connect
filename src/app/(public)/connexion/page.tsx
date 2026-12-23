import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { UserPlus } from "lucide-react";
import { container } from "@/container";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Connexion</h1>
      <p className="mt-1 mb-8 text-sm text-muted">Identifiez-vous avec votre compte professionnel CIS.</p>
      <Suspense>
        <LoginForm />
      </Suspense>
      <Suspense fallback={<div className="mt-6 h-12" />}>
        <RegisterLink />
      </Suspense>
      <p className="mt-6 text-center text-sm text-muted">
        Invité(e) à une réunion ?{" "}
        <Link href="/reunions/rejoindre" className="text-brand hover:underline">
          Rejoindre avec un code
        </Link>
      </p>
    </>
  );
}

/** Lien « Créer un compte », affiché seulement si l'administration autorise l'inscription. */
async function RegisterLink() {
  await connection();
  const policy = await container().userAdmin.registrationPolicy();
  if (!policy.enabled) {
    return (
      <p className="mt-8 text-xs leading-relaxed text-faint">
        Pas encore de compte ? Les comptes sont créés par l&apos;administration CIS : demandez une invitation à votre
        administrateur.
      </p>
    );
  }
  return (
    <div className="mt-6 space-y-4">
      <div className="flex items-center gap-3 text-xs text-faint">
        <span className="h-px flex-1 bg-line" /> Pas encore de compte ? <span className="h-px flex-1 bg-line" />
      </div>
      <Link href="/inscription" className="btn-ghost w-full py-3">
        <UserPlus className="size-4" /> Créer un compte
      </Link>
      <p className="text-xs leading-relaxed text-faint">Mot de passe oublié ? Demandez un lien de réinitialisation à votre administrateur.</p>
    </div>
  );
}
