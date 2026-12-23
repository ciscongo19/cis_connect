import type { Metadata } from "next";
import { JoinByCode } from "@/ui/meetings/join-by-code";
import { Logo } from "@/ui/shell/logo";

export const metadata: Metadata = { title: "Rejoindre une réunion" };

export default function JoinMeetingPage() {
  return (
    <main className="pt-safe pb-safe flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-8">
      <Logo subtitle={false} />
      <div className="w-full max-w-md">
        <JoinByCode />
      </div>
    </main>
  );
}
