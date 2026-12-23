import type { Metadata } from "next";
import { Suspense } from "react";
import { getActor } from "@/server/auth";
import { fullName } from "@/shared/domain/access";
import { MeetingRoom } from "@/ui/meetings/meeting-room";

export const metadata: Metadata = { title: "Réunion" };

/** Hors de l'espace connecté : le lien fonctionne aussi pour une personne sans compte. */
export default function MeetingPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense>
      <Room params={params} />
    </Suspense>
  );
}

async function Room({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const actor = await getActor();
  const viewer = actor ? { name: fullName(actor), avatarColor: actor.avatarColor, avatarUrl: actor.avatarUrl } : null;
  return <MeetingRoom key={code} code={code} viewer={viewer} />;
}
