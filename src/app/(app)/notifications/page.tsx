import type { Metadata } from "next";
import { NotificationsView } from "@/ui/notifications/notifications-view";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <NotificationsView />
    </div>
  );
}
