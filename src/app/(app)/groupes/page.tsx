import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/ui/components/common";
import { GroupsView } from "@/ui/directory/groups-view";

export const metadata: Metadata = { title: "Groupes" };

export default function GroupsPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      {/* useSearchParams (onglet demandé) : rendu client derrière une frontière Suspense */}
      <Suspense fallback={<PageSkeleton />}>
        <GroupsView />
      </Suspense>
    </div>
  );
}
