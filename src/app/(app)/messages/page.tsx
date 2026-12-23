import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "@/ui/components/common";

export const metadata: Metadata = { title: "Messages" };

export default function MessagesIndexPage() {
  return (
    <div className="flex h-full items-center justify-center">
      <EmptyState icon={MessagesSquare} title="Sélectionnez une conversation" text="Choisissez une discussion dans la liste ou démarrez-en une nouvelle avec le bouton +." />
    </div>
  );
}
