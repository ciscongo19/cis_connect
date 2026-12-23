import { prisma } from "@/shared/infrastructure/prisma";
import { fullName } from "@/shared/domain/access";
import type { Prisma } from "@/generated/prisma/client";
import type { AttachmentRecord, AttachmentRepository, LibraryFilter } from "../domain/attachment-repository";

const include = {
  uploader: { select: { firstName: true, lastName: true } },
  conversation: {
    select: {
      type: true,
      title: true,
      members: { where: { leftAt: null }, select: { user: { select: { id: true, firstName: true, lastName: true } } } },
    },
  },
} as const;

type Row = Prisma.AttachmentGetPayload<{ include: typeof include }>;

function toRecord(row: Row, viewerId: string): AttachmentRecord {
  const peer = row.conversation.members.find((m) => m.user.id !== viewerId)?.user;
  return {
    id: row.id,
    conversationId: row.conversationId,
    conversationTitle: row.conversation.type === "GROUP" ? row.conversation.title ?? "Groupe" : peer ? fullName(peer) : "Conversation",
    messageId: row.messageId,
    uploaderName: fullName(row.uploader),
    originalName: row.originalName,
    storageKey: row.storageKey,
    mimeType: row.mimeType,
    size: row.size,
    createdAt: row.createdAt,
  };
}

/** Fichiers des conversations de l'utilisateur, partagés depuis son arrivée, hors messages supprimés. */
async function accessibleBy(userId: string): Promise<Prisma.AttachmentWhereInput> {
  const memberships = await prisma.conversationMember.findMany({ where: { userId, leftAt: null }, select: { conversationId: true, joinedAt: true } });
  return {
    AND: [
      { OR: memberships.map((m) => ({ conversationId: m.conversationId, createdAt: { gte: m.joinedAt } })) },
      { OR: [{ messageId: null }, { message: { deletedAt: null, viewOnce: false } }] },
    ],
  };
}

export class PrismaAttachmentRepository implements AttachmentRepository {
  async totalSize() {
    const result = await prisma.attachment.aggregate({ _sum: { size: true } });
    return result._sum.size ?? 0;
  }

  async findAccessible(id: string, userId: string) {
    const row = await prisma.attachment.findFirst({ where: { id, ...(await accessibleBy(userId)) }, include });
    return row ? toRecord(row, userId) : null;
  }

  async listAccessible(userId: string, filter: LibraryFilter) {
    const rows = await prisma.attachment.findMany({
      where: {
        AND: [
          await accessibleBy(userId),
          filter.conversationId ? { conversationId: filter.conversationId } : {},
          filter.query ? { originalName: { contains: filter.query } } : {},
          filter.kind === "image" ? { mimeType: { startsWith: "image/" } } : {},
          filter.kind === "document" ? { NOT: { mimeType: { startsWith: "image/" } } } : {},
        ],
      },
      include,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map((row) => toRecord(row, userId));
  }
}
