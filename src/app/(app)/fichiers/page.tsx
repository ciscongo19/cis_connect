import type { Metadata } from "next";
import { FilesView } from "@/ui/documents/files-view";

export const metadata: Metadata = { title: "Fichiers" };

export default function FilesPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <FilesView />
    </div>
  );
}
