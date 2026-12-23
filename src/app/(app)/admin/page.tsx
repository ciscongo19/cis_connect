import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Activity, HardDrive, KeyRound, Lock, Megaphone, MessageSquareText, ShieldAlert, UserCheck, UserPlus, UserX, UsersRound, Wifi } from "lucide-react";
import { PERMISSIONS } from "@/shared/domain/access";
import { requirePermission } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton, StatCard } from "@/ui/components/common";
import { formatBytes } from "@/ui/lib/format";

export const metadata: Metadata = { title: "Supervision" };

export default function AdminPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Supervision />
      </Suspense>
    </div>
  );
}

async function Supervision() {
  const actor = await requirePermission(PERMISSIONS.STATS_READ);
  const [stats, settings] = await Promise.all([container().stats.dashboard(actor), container().settings.get()]);
  const max = Math.max(1, ...stats.messages.perDay.map((d) => d.count));
  const storagePct = Math.min(100, (stats.storage.bytes / (settings.storageQuotaMb * 1024 * 1024)) * 100);

  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-3 text-sm font-semibold text-muted">Utilisateurs</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={UserCheck} label="Comptes actifs" value={stats.users.active} tone="success" />
          <StatCard icon={UserX} label="Comptes désactivés" value={stats.users.disabled} tone="danger" />
          <StatCard icon={UserPlus} label="Invitations en attente" value={stats.users.pendingInvitations} tone="amber" />
          <StatCard icon={Wifi} label="Connectés maintenant" value={stats.online} tone="sky" />
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="panel p-5">
          <h2 className="font-semibold">Messages sur 7 jours</h2>
          <p className="text-xs text-muted">{stats.messages.last7Days} messages · {stats.messages.total} au total</p>
          <div className="mt-6 flex h-44 items-end gap-3" role="img" aria-label="Histogramme des messages par jour">
            {stats.messages.perDay.map((d) => (
              <div key={d.day} className="flex flex-1 flex-col items-center gap-2">
                <span className="text-[10px] text-muted">{d.count}</span>
                <div className="w-full rounded-t-lg bg-brand/80" style={{ height: `${Math.max(4, (d.count / max) * 140)}px` }} />
                <span className="text-[10px] text-faint">{new Date(`${d.day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short" })}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel space-y-4 p-5">
          <h2 className="font-semibold">Communications</h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-panel p-3"><MessageSquareText className="mb-1 size-4 text-brand" />{stats.conversations.direct} conversations privées</div>
            <div className="rounded-xl bg-panel p-3"><UsersRound className="mb-1 size-4 text-gold" />{stats.conversations.groups} groupes</div>
            <div className="col-span-2 rounded-xl bg-panel p-3"><Megaphone className="mb-1 size-4 text-amber" />{stats.announcements.active} annonces en cours</div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 text-muted"><HardDrive className="size-3.5" /> Stockage ({stats.storage.files} fichiers)</span>
              <span>{formatBytes(stats.storage.bytes)} / {formatBytes(settings.storageQuotaMb * 1024 * 1024)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-panel">
              <div className={`h-full rounded-full ${storagePct > 85 ? "bg-danger" : "bg-brand"}`} style={{ width: `${storagePct}%` }} />
            </div>
          </div>
        </section>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-muted">Sécurité</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard icon={KeyRound} label="Sessions actives" value={stats.security.activeSessions} tone="brand" />
          <StatCard icon={ShieldAlert} label="Échecs de connexion (24 h)" value={stats.security.failedLogins24h} tone={stats.security.failedLogins24h > 10 ? "danger" : "amber"} />
          <StatCard icon={Lock} label="Comptes verrouillés" value={stats.security.lockedAccounts} tone="danger" />
        </div>
      </section>

      <section className="panel flex flex-wrap items-center gap-3 p-5">
        <Activity className="size-5 text-brand" />
        <p className="flex-1 text-sm text-soft">
          Sauvegardes : utilisez le script <code className="rounded bg-panel px-1.5 py-0.5 text-xs">scripts/backup.ps1</code> (dump MySQL chiffré + fichiers) planifié chaque nuit, et testez la restauration chaque mois (voir README).
        </p>
        <Link href="/admin/audit" className="btn-ghost">Journal d&apos;audit</Link>
      </section>
    </div>
  );
}
