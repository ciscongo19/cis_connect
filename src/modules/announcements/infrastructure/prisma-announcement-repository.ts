import { prisma } from "@/shared/infrastructure/prisma";
import { fullName } from "@/shared/domain/access";
import type { Prisma } from "@/generated/prisma/client";
import type { AnnouncementRepository, AnnouncementView } from "../domain/announcement";

function visibleTo(viewer: { id: string; departmentId: string | null }): Prisma.AnnouncementWhereInput {
  return {
    OR: [
      { departmentId: null },
      ...(viewer.departmentId ? [{ departmentId: viewer.departmentId }] : []),
      { authorId: viewer.id },
    ],
  };
}

export class PrismaAnnouncementRepository implements AnnouncementRepository {
  create(data: Parameters<AnnouncementRepository["create"]>[0]) {
    return prisma.announcement.create({
      data: {
        title: data.title,
        body: data.body,
        priority: data.priority,
        requiresAck: data.requiresAck,
        departmentId: data.departmentId,
        authorId: data.authorId,
      },
      select: { id: true },
    });
  }

  findById(id: string) {
    return prisma.announcement.findUnique({
      where: { id },
      select: { id: true, authorId: true, departmentId: true, archivedAt: true, requiresAck: true },
    });
  }

  async list(
    viewer: { id: string; departmentId: string | null },
    options: { archived: boolean; query?: string; withStatsFor: (a: { authorId: string }) => boolean },
  ): Promise<AnnouncementView[]> {
    const q = options.query?.trim();
    const rows = await prisma.announcement.findMany({
      where: {
        AND: [
          visibleTo(viewer),
          { archivedAt: options.archived ? { not: null } : null },
          q ? { OR: [{ title: { contains: q } }, { body: { contains: q } }] } : {},
        ],
      },
      orderBy: { publishedAt: "desc" },
      take: 100,
      include: {
        author: { select: { firstName: true, lastName: true } },
        department: { select: { name: true } },
        reads: { where: { userId: viewer.id }, select: { readAt: true, acknowledgedAt: true } },
        _count: { select: { reads: true } },
      },
    });

    const statsIds = rows.filter((r) => options.withStatsFor(r)).map((r) => r.id);
    const ackCounts = statsIds.length
      ? await prisma.announcementRead.groupBy({ by: ["announcementId"], where: { announcementId: { in: statsIds }, acknowledgedAt: { not: null } }, _count: true })
      : [];
    const audiences = new Map<string | null, number>();
    for (const row of rows.filter((r) => statsIds.includes(r.id))) {
      if (!audiences.has(row.departmentId)) {
        audiences.set(row.departmentId, await prisma.user.count({ where: { status: "ACTIVE", ...(row.departmentId ? { departmentId: row.departmentId } : {}) } }));
      }
    }

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      priority: row.priority,
      requiresAck: row.requiresAck,
      departmentId: row.departmentId,
      departmentName: row.department?.name ?? null,
      authorId: row.authorId,
      authorName: fullName(row.author),
      publishedAt: row.publishedAt,
      archivedAt: row.archivedAt,
      readAt: row.reads[0]?.readAt ?? null,
      acknowledgedAt: row.reads[0]?.acknowledgedAt ?? null,
      stats: statsIds.includes(row.id)
        ? {
            reads: row._count.reads,
            acknowledgements: ackCounts.find((a) => a.announcementId === row.id)?._count ?? 0,
            audience: audiences.get(row.departmentId) ?? 0,
          }
        : null,
    }));
  }

  async audience(departmentId: string | null) {
    const rows = await prisma.user.findMany({
      where: { status: "ACTIVE", ...(departmentId ? { departmentId } : {}) },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async markRead(id: string, userId: string, at: Date) {
    await prisma.announcementRead.upsert({
      where: { announcementId_userId: { announcementId: id, userId } },
      create: { announcementId: id, userId, readAt: at },
      update: {},
    });
  }

  async acknowledge(id: string, userId: string, at: Date) {
    await prisma.announcementRead.upsert({
      where: { announcementId_userId: { announcementId: id, userId } },
      create: { announcementId: id, userId, readAt: at, acknowledgedAt: at },
      update: { acknowledgedAt: at },
    });
  }

  async setArchived(id: string, at: Date | null) {
    await prisma.announcement.update({ where: { id }, data: { archivedAt: at } });
  }

  pendingAcknowledgements(viewer: { id: string; departmentId: string | null }) {
    return prisma.announcement.count({
      where: {
        AND: [visibleTo(viewer), { archivedAt: null, requiresAck: true, authorId: { not: viewer.id } }],
        reads: { none: { userId: viewer.id, acknowledgedAt: { not: null } } },
      },
    });
  }
}
