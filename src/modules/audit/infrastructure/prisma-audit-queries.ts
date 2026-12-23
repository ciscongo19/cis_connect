import { prisma } from "@/shared/infrastructure/prisma";
import { verifyAuditChain } from "@/shared/infrastructure/audit-logger";
import { fullName } from "@/shared/domain/access";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditFilter, AuditQueries } from "../application/audit-service";

export class PrismaAuditQueries implements AuditQueries {
  async list(filter: AuditFilter, pageSize: number) {
    const q = filter.actorQuery?.trim();
    const where: Prisma.AuditLogWhereInput = {
      action: filter.action || undefined,
      createdAt: { gte: filter.from, lte: filter.to },
      ...(q
        ? { actor: { OR: [{ firstName: { contains: q } }, { lastName: { contains: q } }, { email: { contains: q } }] } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { id: "desc" },
        skip: (Math.max(1, filter.page) - 1) * pageSize,
        take: pageSize,
        include: { actor: { select: { firstName: true, lastName: true } } },
      }),
      prisma.auditLog.count({ where }),
    ]);
    return {
      total,
      rows: rows.map((row) => ({
        id: row.id.toString(),
        createdAt: row.createdAt,
        action: row.action,
        actorName: row.actor ? fullName(row.actor) : null,
        targetType: row.targetType,
        targetId: row.targetId,
        ip: row.ip,
        metadata: row.metadata,
      })),
    };
  }

  async actions() {
    const rows = await prisma.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } });
    return rows.map((r) => r.action);
  }

  verify() {
    return verifyAuditChain();
  }
}
