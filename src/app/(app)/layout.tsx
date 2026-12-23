import { Suspense } from "react";
import { ROLE_LABELS, fullName } from "@/shared/domain/access";
import { requireActor } from "@/server/auth";
import { container } from "@/container";
import { CallProvider } from "@/ui/calls/call-provider";
import { AppShell } from "@/ui/shell/app-shell";
import { LogoMark } from "@/ui/shell/logo";
import { AppearanceSync } from "@/ui/shell/appearance-sync";
import { RealtimeProvider, type Viewer } from "@/ui/realtime/realtime-provider";

/** Espace authentifié : la session est lue à la requête, derrière une frontière Suspense. */
export default function AuthenticatedLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <Session>{children}</Session>
    </Suspense>
  );
}

async function Session({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const appearance = await container().account.getAppearance(actor);
  const viewer: Viewer = {
    id: actor.id,
    name: fullName(actor),
    firstName: actor.firstName,
    username: actor.username,
    avatarColor: actor.avatarColor,
    avatarUrl: actor.avatarUrl,
    roleLabels: actor.roles.map((r) => ROLE_LABELS[r]),
    permissions: actor.permissions,
  };
  return (
    <RealtimeProvider viewer={viewer}>
      <AppearanceSync {...appearance} />
      <CallProvider>
        <AppShell>{children}</AppShell>
      </CallProvider>
    </RealtimeProvider>
  );
}

function ShellFallback() {
  return (
    <div className="flex h-dvh items-center justify-center">
      <LogoMark className="size-14 animate-pulse" />
    </div>
  );
}
