import type { Metadata } from "next";
import { Suspense } from "react";
import { requireActor } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { ProfileView } from "@/ui/profile/profile-view";

export const metadata: Metadata = { title: "Profil" };

export default function ProfilePage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Profile />
      </Suspense>
    </div>
  );
}

async function Profile() {
  await requireActor();
  const { passwordMinLength } = await container().settings.get();
  return <ProfileView minPasswordLength={passwordMinLength} />;
}
