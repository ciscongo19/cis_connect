import type { Metadata } from "next";
import { Suspense } from "react";
import { can, PERMISSIONS } from "@/shared/domain/access";
import { requireActor } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { AnnouncementsBoard } from "@/ui/announcements/announcements-board";

export const metadata: Metadata = { title: "Annonces" };

export default function AnnouncementsPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Board />
      </Suspense>
    </div>
  );
}

async function Board() {
  const actor = await requireActor();
  const c = container();
  const canPublishAll = can(actor, PERMISSIONS.ANNOUNCEMENTS_PUBLISH);
  const departments = (await c.departments.list())
    .filter((d) => canPublishAll || d.id === actor.departmentId)
    .map((d) => ({ id: d.id, name: d.name }));
  return <AnnouncementsBoard canPublish={c.announcements.canPublish(actor)} canPublishAll={canPublishAll} departments={departments} />;
}
