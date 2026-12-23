import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { LogoMark } from "@/ui/shell/logo";
import { RetryButton } from "./retry-button";

export const metadata: Metadata = { title: "Hors ligne" };

/** Page statique mise en cache par le service worker, affichée sans réseau. */
export default function OfflinePage() {
  return (
    <main className="pt-safe flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <LogoMark className="mb-8 size-16" />
      <span className="mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-amber/15 text-amber">
        <WifiOff className="size-6" />
      </span>
      <h1 className="text-xl font-semibold">Vous êtes hors ligne</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">
        CIS Connect a besoin d&apos;une connexion pour afficher vos conversations. Aucune donnée confidentielle n&apos;est
        conservée sur cet appareil.
      </p>
      <RetryButton />
    </main>
  );
}
