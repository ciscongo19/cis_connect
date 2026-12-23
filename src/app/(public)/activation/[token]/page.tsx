import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { container } from "@/container";
import { Alert, Spinner } from "@/ui/components/common";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "Activation du compte" };

export default function ActivationPage({ params }: PageProps<"/activation/[token]">) {
  return (
    <>
      <h1 className="text-2xl font-semibold">Définir votre mot de passe</h1>
      <p className="mt-1 mb-8 text-sm text-muted">Ce lien est personnel et à usage unique.</p>
      <Suspense fallback={<Spinner />}>
        <Activation params={params} />
      </Suspense>
    </>
  );
}

async function Activation({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [valid, settings] = await Promise.all([container().userAdmin.isResetTokenValid(token), container().settings.get()]);
  if (!valid) {
    return (
      <div className="space-y-4">
        <Alert>Ce lien est invalide ou a expiré. Demandez un nouveau lien à votre administrateur.</Alert>
        <Link href="/connexion" className="btn-ghost w-full">Retour à la connexion</Link>
      </div>
    );
  }
  return <SetPasswordForm token={token} minLength={settings.passwordMinLength} />;
}
