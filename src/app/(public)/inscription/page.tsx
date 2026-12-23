import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { container } from "@/container";
import { Alert, Spinner } from "@/ui/components/common";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Créer un compte" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Créer un compte</h1>
      <p className="mt-1 mb-8 text-sm text-muted">Rejoignez la plateforme de communication interne de CIS Congo.</p>
      <Suspense fallback={<Spinner />}>
        <Registration />
      </Suspense>
      <p className="mt-8 text-center text-sm text-muted">
        Déjà un compte ?{" "}
        <Link href="/connexion" className="font-medium text-brand hover:underline">
          Se connecter
        </Link>
      </p>
    </>
  );
}

async function Registration() {
  await connection();
  const policy = await container().userAdmin.registrationPolicy();
  if (!policy.enabled) {
    return <Alert>L&apos;inscription libre est désactivée. Demandez une invitation à l&apos;administration CIS.</Alert>;
  }
  return <RegisterForm domains={policy.domains} requiresApproval={policy.requiresApproval} minLength={policy.passwordMinLength} />;
}
