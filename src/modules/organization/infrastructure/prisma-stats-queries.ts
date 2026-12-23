import { prisma } from "@/shared/infrastructure/prisma";
import type { PlatformStats, StatsQueries } from "../application/stats-service";

const DAY = 86_400_000;

export class PrismaStatsQueries implements StatsQueries {
  async collect(now: Date): Promise<PlatformStats> {
    const since7 = new Date(now.getTime() - 7 * DAY);
    const since24h = new Date(now.getTime() - DAY);
    const [
      active,
      disabled,
      pendingInvitations,
      direct,
      groups,
      totalMessages,
      last7,
      perDayRows,
      storage,
      activeSessions,
      failedLogins24h,
      lockedAccounts,
      activeAnnouncements,
    ] = await Promise.all([
      prisma.user.count({ where: { status: "ACTIVE" } }),
      prisma.user.count({ where: { status: "DISABLED" } }),
      prisma.invitation.count({ where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } }),
      prisma.conversation.count({ where: { type: "DIRECT" } }),
      prisma.conversation.count({ where: { type: "GROUP" } }),
      prisma.message.count({ where: { kind: { not: "SYSTEM" } } }),
      prisma.message.count({ where: { kind: { not: "SYSTEM" }, createdAt: { gte: since7 } } }),
      prisma.$queryRaw<{ day: string; n: bigint }[]>`
        SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS n
        FROM messages
        WHERE created_at >= ${since7} AND kind <> 'SYSTEM'
        GROUP BY day ORDER BY day`,
      prisma.attachment.aggregate({ _count: true, _sum: { size: true } }),
      prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: now } } }),
      prisma.auditLog.count({ where: { action: "auth.login_failed", createdAt: { gte: since24h } } }),
      prisma.user.count({ where: { lockedUntil: { gt: now } } }),
      prisma.announcement.count({ where: { archivedAt: null } }),
    ]);

    const counts = new Map(perDayRows.map((r) => [r.day, Number(r.n)]));
    const perDay = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(now.getTime() - (6 - i) * DAY).toISOString().slice(0, 10);
      return { day, count: counts.get(day) ?? 0 };
    });

    return {
      users: { active, disabled, pendingInvitations },
      conversations: { direct, groups },
      messages: { total: totalMessages, last7Days: last7, perDay },
      storage: { files: storage._count, bytes: storage._sum.size ?? 0 },
      security: { activeSessions, failedLogins24h, lockedAccounts },
      announcements: { active: activeAnnouncements },
    };
  }
}
