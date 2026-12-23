import { Lock, MessagesSquare, ShieldCheck } from "lucide-react";
import { InstallBanner } from "@/ui/pwa/install-banner";
import { Logo } from "@/ui/shell/logo";

export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-surface p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-32 -right-32 size-96 rounded-full bg-brand/20 blur-3xl" />
        <div className="absolute -bottom-40 -left-20 size-96 rounded-full bg-gold/10 blur-3xl" />
        <Logo />
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-semibold">
            Toutes les communications de <span className="text-brand">CIS Congo</span>, au même endroit.
          </h2>
          <ul className="mt-8 space-y-4 text-sm text-soft">
            <li className="flex items-center gap-3">
              <MessagesSquare className="size-5 text-brand" /> Messagerie instantanée, groupes et annonces officielles
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck className="size-5 text-gold" /> Accès réservé aux collaborateurs, droits contrôlés côté serveur
            </li>
            <li className="flex items-center gap-3">
              <Lock className="size-5 text-sky" /> Données hébergées et administrées par CIS
            </li>
          </ul>
        </div>
        <p className="relative text-xs text-faint">© CIS Congo — Plateforme à usage strictement interne.</p>
      </section>
      <main className="pt-safe pb-safe flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <Logo />
          </div>
          {children}
          <InstallBanner className="mt-6" />
        </div>
      </main>
    </div>
  );
}
