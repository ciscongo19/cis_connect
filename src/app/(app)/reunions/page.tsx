import type { Metadata } from "next";
import { MeetingsView } from "@/ui/meetings/meetings-view";

export const metadata: Metadata = { title: "Réunions" };

export default function MeetingsPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <MeetingsView />
    </div>
  );
}
