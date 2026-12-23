import { Suspense } from "react";
import { MessagesWorkspace } from "@/ui/messaging/messages-workspace";

export default function MessagesLayout({ children }: LayoutProps<"/messages">) {
  return (
    <Suspense>
      <MessagesWorkspace>{children}</MessagesWorkspace>
    </Suspense>
  );
}
