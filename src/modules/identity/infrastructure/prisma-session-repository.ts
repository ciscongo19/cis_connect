import { prisma } from "@/shared/infrastructure/prisma";
import type { SessionRecord, SessionRepository } from "../domain/repositories";

const select = {
  id: true,
  userId: true,
  userAgent: true,
  ip: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
} as const;

export class PrismaSessionRepository implements SessionRepository {
  create(data: { userId: string; tokenHash: string; userAgent: string | null; ip: string | null; expiresAt: Date }): Promise<SessionRecord> {
    return prisma.session.create({ data, select });
  }

  findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    return prisma.session.findUnique({ where: { tokenHash }, select });
  }

  async touch(id: string, at: Date) {
    await prisma.session.update({ where: { id }, data: { lastUsedAt: at } });
  }

  async revoke(id: string, at: Date) {
    await prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at } });
  }

  async revokeAllForUser(userId: string, at: Date, exceptSessionId?: string) {
    const result = await prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: at },
    });
    return result.count;
  }

  listActiveForUser(userId: string, now: Date): Promise<SessionRecord[]> {
    return prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastUsedAt: "desc" },
      select,
    });
  }

  countActive(now: Date) {
    return prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: now } } });
  }
}
