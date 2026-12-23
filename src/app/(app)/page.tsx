import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Bell, Megaphone, MessageSquareText, UsersRound } from "lucide-react";
import { can, PERMISSIONS } from "@/shared/domain/access";
import { requireActor } from "@/server/auth";
import { container } from "@/container";
import { Avatar } from "@/ui/components/avatar";
import { CountBadge, PageSkeleton, StatCard } from "@/ui/components/common";
import { formatListDate } from "@/ui/lib/format";

export const metadata: Metadata = { title: "Tableau de bord" };

export default function DashboardPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Dashboard />
      </Suspense>
    </div>
  );
}

const PRIORITY = {
  NORMAL: "bg-sky/15 text-sky",
  IMPORTANT: "bg-amber/15 text-amber",
  URGENT: "bg-danger/15 text-danger",
} as const;

async function Dashboard() {
  const actor = await requireActor();
  const c = container();
  const [conversations, unread, notifications, pendingAcks, announcements] = await Promise.all([
    c.messaging.listConversations(actor),
    c.messaging.unreadTotal(actor),
    c.notifications.countUnread(actor),
    c.announcements.pendingAcknowledgements(actor),
    c.announcements.list(actor),
  ]);
  const groups = conversations.filter((conv) => conv.type === "GROUP").length;

  return (
    <div className="space-y-6">
      <section className="panel relative overflow-hidden p-6">
        <div className="absolute -top-20 -right-10 size-64 rounded-full bg-brand/15 blur-3xl" />
        <p className="relative text-sm text-muted">Bonjour,</p>
        <h2 className="relative text-2xl font-semibold">{actor.firstName}</h2>
        <p className="relative mt-1 max-w-xl text-sm text-soft">
          {unread > 0 ? `Vous avez ${unread} message${unread > 1 ? "s" : ""} non lu${unread > 1 ? "s" : ""}.` : "Vous êtes à jour dans vos conversations."}
          {pendingAcks > 0 && ` ${pendingAcks} annonce${pendingAcks > 1 ? "s" : ""} attend${pendingAcks > 1 ? "ent" : ""} votre accusé de lecture.`}
        </p>
        <div className="relative mt-5 flex flex-wrap gap-2">
          <Link href="/messages" className="btn-primary">
            <MessageSquareText className="size-4" /> Ouvrir la messagerie
          </Link>
          <Link href="/annuaire" className="btn-ghost">Annuaire</Link>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={MessageSquareText} label="Messages non lus" value={unread} tone="brand" />
        <StatCard icon={Bell} label="Notifications" value={notifications} tone="sky" />
        <StatCard icon={Megaphone} label="Annonces à confirmer" value={pendingAcks} tone="amber" />
        <StatCard icon={UsersRound} label="Groupes" value={groups} hint={`${conversations.length} conversations au total`} tone="gold" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="panel p-5">
          <header className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold">Conversations récentes</h3>
            <Link href="/messages" className="flex items-center gap-1 text-xs text-brand hover:underline">
              Tout voir <ArrowRight className="size-3" />
            </Link>
          </header>
          {conversations.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">Aucune conversation pour le moment.</p>
          ) : (
            <ul className="space-y-1">
              {conversations.slice(0, 6).map((conv) => (
                <li key={conv.id}>
                  <Link href={`/messages/${conv.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-hover/60">
                    <Avatar name={conv.title} color={conv.avatarColor} src={conv.avatarUrl} size="sm" group={conv.type === "GROUP"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{conv.title}</span>
                      <span className="block truncate text-xs text-muted">{conv.lastMessage?.preview ?? "Aucun message"}</span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <span className="text-[10px] text-faint">{formatListDate(conv.lastMessageAt)}</span>
                      <CountBadge count={conv.unread} tone="sky" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel p-5">
          <header className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold">Dernières annonces</h3>
            <Link href="/annonces" className="flex items-center gap-1 text-xs text-brand hover:underline">
              Tout voir <ArrowRight className="size-3" />
            </Link>
          </header>
          {announcements.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">Aucune annonce publiée.</p>
          ) : (
            <ul className="space-y-3">
              {announcements.slice(0, 4).map((a) => (
                <li key={a.id}>
                  <Link href={`/annonces#${a.id}`} className="block rounded-xl bg-panel p-3 hover:bg-hover">
                    <span className="flex items-center gap-2">
                      <span className={`chip ${PRIORITY[a.priority]}`}>{a.priority === "NORMAL" ? "Info" : a.priority === "IMPORTANT" ? "Important" : "Urgent"}</span>
                      {a.requiresAck && !a.acknowledgedAt && a.authorId !== actor.id && <span className="chip bg-brand-soft text-brand">À confirmer</span>}
                    </span>
                    <span className="mt-2 block text-sm font-medium">{a.title}</span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {a.authorName} · {formatListDate(a.publishedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {can(actor, PERMISSIONS.STATS_READ) && (
        <Link href="/admin" className="panel flex items-center justify-between p-5 hover:bg-panel">
          <span>
            <span className="block font-semibold">Supervision de la plateforme</span>
            <span className="text-sm text-muted">Utilisateurs, volumes, sécurité et stockage.</span>
          </span>
          <ArrowRight className="size-5 text-brand" />
        </Link>
      )}
    </div>
  );
}
