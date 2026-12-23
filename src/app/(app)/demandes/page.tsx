import type { Metadata } from "next";
import { RequestsView } from "@/ui/contacts/requests-view";

export const metadata: Metadata = { title: "Demandes" };

export default function RequestsPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <RequestsView />
    </div>
  );
}
