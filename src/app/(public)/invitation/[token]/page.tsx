import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { container } from "@/container";
import { Alert, Spinner } from "@/ui/components/common";
import { AcceptInvitationForm } from "./accept-form";

export const metadata: Metadata = { title: "Invitation" };

export default function InvitationPage({ params }: PageProps<"/invitation/[token]">) {
  return (
    <>
      <h1 className="text-2xl font-semibold">Rejoindre CIS Connect</h1>
      <p className="mt-1 mb-8 text-sm text-muted">Vous avez été invité par l&apos;administration CIS.</p>
      <Suspense fallback={<Spinner />}>
        <Invitation params={params} />
      </Suspense>
    </>
  );
}

async function Invitation({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invitation, settings] = await Promise.all([container().userAdmin.getInvitation(token), container().settings.get()]);
  if (!invitation) {
    return (
      <div className="space-y-4">
        <Alert>Cette invitation est invalide, expirée ou déjà utilisée.</Alert>
        <Link href="/connexion" className="btn-ghost w-full">Retour à la connexion</Link>
      </div>
    );
  }
  return <AcceptInvitationForm token={token} email={invitation.email} minLength={settings.passwordMinLength} />;
}
