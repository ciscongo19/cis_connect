import type { Metadata } from "next";
import { Suspense } from "react";
import { SearchView } from "@/ui/search/search-view";

export const metadata: Metadata = { title: "Recherche" };

export default function SearchPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense>
        <SearchView />
      </Suspense>
    </div>
  );
}
