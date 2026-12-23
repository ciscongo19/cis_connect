import type { Metadata } from "next";
import { StarredView } from "@/ui/messaging/starred-view";

export const metadata: Metadata = { title: "Messages importants" };

export default function StarredMessagesPage() {
  return <StarredView />;
}
