import { createHash } from "node:crypto";
import { prisma } from "@/shared/infrastructure/prisma";
import { fullName, isRoleCode } from "@/shared/domain/access";
import type {
  InvitationRecord,
  InvitationRepository,
  PasswordResetRepository,
  PushSubscriptionRepository,
} from "../domain/repositories";

type InvitationRow = Awaited<ReturnType<typeof prisma.invitation.findUniqueOrThrow>>;

function toInvitation(row: InvitationRow): InvitationRecord {
  return {
    id: row.id,
    email: row.email,
    roleCode: isRoleCode(row.roleCode) ? row.roleCode : "COLLABORATOR",
    departmentId: row.departmentId,
    conversationId: row.conversationId,
    invitedById: row.invitedById,
    expiresAt: row.expiresAt,
    acceptedAt: row.acceptedAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

export class PrismaInvitationRepository implements InvitationRepository {
  async create(data: Parameters<InvitationRepository["create"]>[0]) {
    return toInvitation(await prisma.invitation.create({ data }));
  }

  async findByTokenHash(tokenHash: string) {
    const row = await prisma.invitation.findUnique({ where: { tokenHash } });
    return row ? toInvitation(row) : null;
  }

  async findById(id: string) {
    const row = await prisma.invitation.findUnique({ where: { id } });
    return row ? toInvitation(row) : null;
  }

  async listPendingForEmail(email: string, now: Date) {
    const rows = await prisma.invitation.findMany({
      where: { email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(toInvitation);
  }

  async markAccepted(id: string, at: Date) {
    await prisma.invitation.update({ where: { id }, data: { acceptedAt: at } });
  }

  async revoke(id: string, at: Date) {
    await prisma.invitation.update({ where: { id }, data: { revokedAt: at } });
  }

  async listPending(now: Date) {
    const rows = await prisma.invitation.findMany({
      where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      include: {
        invitedBy: { select: { firstName: true, lastName: true } },
        department: { select: { name: true } },
        conversation: { select: { title: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => ({
      ...toInvitation(row),
      invitedByName: fullName(row.invitedBy),
      departmentName: row.department?.name ?? null,
      groupTitle: row.conversation?.title ?? null,
    }));
  }
}

export class PrismaPasswordResetRepository implements PasswordResetRepository {
  async create(data: { userId: string; tokenHash: string; expiresAt: Date }) {
    await prisma.passwordReset.create({ data });
  }

  findValid(tokenHash: string, now: Date) {
    return prisma.passwordReset.findFirst({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      select: { id: true, userId: true },
    });
  }

  async markUsed(id: string, at: Date) {
    await prisma.passwordReset.update({ where: { id }, data: { usedAt: at } });
  }
}

export class PrismaPushSubscriptionRepository implements PushSubscriptionRepository {
  async upsert(data: { userId: string; endpoint: string; p256dh: string; auth: string; userAgent: string | null }) {
    const endpointHash = createHash("sha256").update(data.endpoint).digest("hex");
    await prisma.pushSubscription.upsert({
      where: { endpointHash },
      create: { ...data, endpointHash },
      update: { ...data },
    });
  }

  async remove(userId: string, endpoint: string) {
    const endpointHash = createHash("sha256").update(endpoint).digest("hex");
    await prisma.pushSubscription.deleteMany({ where: { userId, endpointHash } });
  }

  countForUser(userId: string) {
    return prisma.pushSubscription.count({ where: { userId } });
  }
}
