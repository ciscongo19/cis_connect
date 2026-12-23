import { prisma } from "@/shared/infrastructure/prisma";
import type { NotificationDraft, NotificationRepository } from "../domain/notification";

export class PrismaNotificationRepository implements NotificationRepository {
  async createForUsers(userIds: string[], draft: NotificationDraft) {
    if (userIds.length === 0) return;
    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: draft.type,
        title: draft.title.slice(0, 200),
        body: draft.body?.slice(0, 500) ?? null,
        link: draft.link ?? null,
      })),
    });
  }

  list(userId: string, options: { unreadOnly?: boolean; take: number }) {
    return prisma.notification.findMany({
      where: { userId, ...(options.unreadOnly ? { readAt: null } : {}) },
      orderBy: { createdAt: "desc" },
      take: options.take,
      select: { id: true, type: true, title: true, body: true, link: true, readAt: true, createdAt: true },
    });
  }

  countUnread(userId: string) {
    return prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, ids: string[] | "all", at: Date) {
    await prisma.notification.updateMany({
      where: { userId, readAt: null, ...(ids === "all" ? {} : { id: { in: ids } }) },
      data: { readAt: at },
    });
  }

  async preferences(userIds: string[]) {
    if (userIds.length === 0) return [];
    const rows = await prisma.user.findMany({
      where: { id: { in: userIds }, status: "ACTIVE" },
      select: { id: true, pushEnabled: true, pushPreview: true, presenceMode: true },
    });
    return rows.map((r) => ({ userId: r.id, pushEnabled: r.pushEnabled, pushPreview: r.pushPreview, presenceMode: r.presenceMode }));
  }
}
