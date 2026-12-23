import { prisma } from "@/shared/infrastructure/prisma";
import { avatarUrl } from "@/shared/domain/avatar";
import { fullName } from "@/shared/domain/access";
import type { Prisma } from "@/generated/prisma/client";
import type { UserRef } from "@/modules/messaging/application/dto";
import type { StatusAuthorDto, StatusFeed, StatusItemDto, StatusRecord, StatusRepository } from "../application/status-service";
import { isStatusBackground } from "../domain/status";

const authorSelect = { id: true, firstName: true, lastName: true, username: true, avatarColor: true, avatarKey: true } as const;

function toUserRef(user: { id: string; firstName: string; lastName: string; username: string; avatarColor: string; avatarKey: string | null }): UserRef {
  return { id: user.id, name: fullName(user), username: user.username, avatarColor: user.avatarColor, avatarUrl: avatarUrl(user.id, user.avatarKey) };
}

/** Auteurs actifs ayant au moins une discussion ou un groupe en commun avec cet utilisateur. */
function sharedWith(viewerId: string): Prisma.UserWhereInput {
  return { status: "ACTIVE", memberships: { some: { leftAt: null, conversation: { members: { some: { userId: viewerId, leftAt: null } } } } } };
}

export class PrismaStatusRepository implements StatusRepository {
  async create(data: Parameters<StatusRepository["create"]>[0]): Promise<StatusRecord> {
    const row = await prisma.status.create({ data, include: { author: { select: authorSelect } } });
    return { ...row, authorName: fullName(row.author) };
  }

  async findVisible(id: string, viewerId: string, now: Date): Promise<StatusRecord | null> {
    const row = await prisma.status.findFirst({
      where: { id, expiresAt: { gt: now }, OR: [{ authorId: viewerId }, { author: sharedWith(viewerId) }] },
      include: { author: { select: authorSelect } },
    });
    return row ? { ...row, authorName: fullName(row.author) } : null;
  }

  async feed(viewerId: string, now: Date): Promise<StatusFeed> {
    const rows = await prisma.status.findMany({
      where: { expiresAt: { gt: now }, OR: [{ authorId: viewerId }, { author: sharedWith(viewerId) }] },
      orderBy: { createdAt: "asc" },
      take: 500,
      include: {
        author: { select: authorSelect },
        views: { where: { userId: viewerId }, select: { userId: true } },
        _count: { select: { views: true } },
      },
    });
    const mine: StatusItemDto[] = [];
    const others = new Map<string, StatusAuthorDto>();
    for (const row of rows) {
      const own = row.authorId === viewerId;
      const item: StatusItemDto = {
        id: row.id,
        text: row.text,
        background: isStatusBackground(row.background) ? row.background : null,
        mediaUrl: row.storageKey ? `/api/statuses/${row.id}/media` : null,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        viewed: own || row.views.length > 0,
        viewCount: own ? row._count.views : null,
      };
      if (own) {
        mine.push(item);
        continue;
      }
      const entry = others.get(row.authorId) ?? { author: toUserRef(row.author), items: [], unseen: 0 };
      entry.items.push(item);
      if (!item.viewed) entry.unseen++;
      others.set(row.authorId, entry);
    }
    // Récents d'abord : l'ordre de la map suit le plus ancien statut de chaque auteur.
    const latest = (entry: StatusAuthorDto) => entry.items.at(-1)?.createdAt ?? "";
    return { mine, others: [...others.values()].sort((a, b) => latest(b).localeCompare(latest(a))) };
  }

  async unseenCount(viewerId: string, now: Date) {
    const authors = await prisma.status.findMany({
      where: { expiresAt: { gt: now }, authorId: { not: viewerId }, author: sharedWith(viewerId), views: { none: { userId: viewerId } } },
      distinct: ["authorId"],
      select: { authorId: true },
    });
    return authors.length;
  }

  async recordView(statusId: string, userId: string, at: Date) {
    await prisma.statusView.upsert({ where: { statusId_userId: { statusId, userId } }, create: { statusId, userId, viewedAt: at }, update: {} });
  }

  async viewers(statusId: string) {
    const rows = await prisma.statusView.findMany({ where: { statusId }, orderBy: { viewedAt: "desc" }, include: { user: { select: authorSelect } } });
    return rows.map((row) => ({ user: toUserRef(row.user), at: row.viewedAt.toISOString() }));
  }

  async remove(id: string) {
    await prisma.status.delete({ where: { id } });
  }

  async audience(authorId: string) {
    const rows = await prisma.user.findMany({ where: { id: { not: authorId }, ...sharedWith(authorId) }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async purgeExpired(now: Date) {
    const expired = { expiresAt: { lte: now } };
    const rows = await prisma.status.findMany({ where: { ...expired, storageKey: { not: null } }, select: { storageKey: true } });
    await prisma.status.deleteMany({ where: expired });
    return rows.flatMap((r) => (r.storageKey ? [r.storageKey] : []));
  }
}
