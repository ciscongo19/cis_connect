import type { Metadata } from "next";
import { AppearanceView } from "@/ui/appearance/appearance-view";

export const metadata: Metadata = { title: "Apparence" };

export default function AppearancePage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <AppearanceView />
    </div>
  );
}
