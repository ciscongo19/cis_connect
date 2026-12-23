import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatThread } from "@/ui/messaging/chat-thread";

export const metadata: Metadata = { title: "Discussion" };

export default function ConversationPage({ params }: PageProps<"/messages/[id]">) {
  return (
    <Suspense>
      <Thread params={params} />
    </Suspense>
  );
}

async function Thread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // key : réinitialise complètement l'état du fil quand on change de conversation.
  return <ChatThread key={id} conversationId={id} />;
}
