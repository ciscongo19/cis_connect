import type { Metadata } from "next";
import { Suspense } from "react";
import { requireActor } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { DirectoryView } from "@/ui/directory/directory-view";

export const metadata: Metadata = { title: "Annuaire" };

export default function DirectoryPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Directory />
      </Suspense>
    </div>
  );
}

async function Directory() {
  await requireActor();
  const departments = (await container().departments.list()).map((d) => ({ id: d.id, name: d.name }));
  return <DirectoryView departments={departments} />;
}
