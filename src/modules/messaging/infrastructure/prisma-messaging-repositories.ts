import { prisma } from "@/shared/infrastructure/prisma";
import { fullName } from "@/shared/domain/access";
import { Conversation } from "../domain/conversation";
import { Message } from "../domain/message";
import type {
  ConversationRepository,
  MessageRepository,
  NewConversation,
  NewMessage,
  ReceiptChange,
  UserDirectory,
} from "../domain/repositories";

const memberSelect = { userId: true, role: true, pinned: true, muted: true, archived: true, joinedAt: true, leftAt: true } as const;

type ConversationRow = NonNullable<Awaited<ReturnType<typeof findConversation>>>;

function findConversation(where: { id: string } | { directKey: string }) {
  return prisma.conversation.findUnique({ where, include: { members: { select: memberSelect } } });
}

function toConversation(row: ConversationRow): Conversation {
  return Conversation.restore({
    id: row.id,
    type: row.type,
    directKey: row.directKey,
    title: row.title,
    description: row.description,
    rules: row.rules,
    createdById: row.createdById,
    onlyAdminsCanSend: row.onlyAdminsCanSend,
    avatarKey: row.avatarKey,
    members: row.members,
  });
}

export class PrismaConversationRepository implements ConversationRepository {
  async findById(id: string) {
    const row = await findConversation({ id });
    return row ? toConversation(row) : null;
  }

  async findByDirectKey(directKey: string) {
    const row = await findConversation({ directKey });
    return row ? toConversation(row) : null;
  }

  async create(data: NewConversation) {
    const row = await prisma.conversation.create({
      data: {
        type: data.type,
        directKey: data.directKey,
        title: data.title,
        description: data.description,
        rules: data.rules,
        createdById: data.createdById,
        members: { create: data.members },
      },
      include: { members: { select: memberSelect } },
    });
    return toConversation(row);
  }

  async save(conversation: Conversation) {
    const s = conversation.snapshot();
    await prisma.$transaction([
      prisma.conversation.update({
        where: { id: s.id },
        data: { title: s.title, description: s.description, rules: s.rules, onlyAdminsCanSend: s.onlyAdminsCanSend, avatarKey: s.avatarKey },
      }),
      ...s.members.map((m) =>
        prisma.conversationMember.upsert({
          where: { conversationId_userId: { conversationId: s.id, userId: m.userId } },
          create: { conversationId: s.id, ...m },
          update: { role: m.role, pinned: m.pinned, muted: m.muted, archived: m.archived, joinedAt: m.joinedAt, leftAt: m.leftAt },
        }),
      ),
    ]);
  }

  async memberConversationIds(userId: string) {
    const rows = await prisma.conversationMember.findMany({ where: { userId, leftAt: null }, select: { conversationId: true } });
    return rows.map((r) => r.conversationId);
  }
}

const messageSelect = {
  id: true,
  conversationId: true,
  authorId: true,
  kind: true,
  body: true,
  replyToId: true,
  forwarded: true,
  viewOnce: true,
  pinnedAt: true,
  editedAt: true,
  deletedAt: true,
  createdAt: true,
} as const;

export class PrismaMessageRepository implements MessageRepository {
  async findById(id: string) {
    const row = await prisma.message.findUnique({ where: { id }, select: messageSelect });
    return row ? Message.restore(row) : null;
  }

  async create(data: NewMessage) {
    const row = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          conversationId: data.conversationId,
          authorId: data.authorId,
          kind: data.kind,
          body: data.body,
          replyToId: data.replyToId,
          forwarded: data.forwarded ?? false,
          viewOnce: data.viewOnce ?? false,
          receipts: { create: data.recipientIds.map((userId) => ({ userId })) },
          attachments: {
            create: data.files.map((f) => ({
              conversationId: data.conversationId,
              uploaderId: data.authorId,
              originalName: f.originalName,
              storageKey: f.storageKey,
              mimeType: f.mimeType,
              size: f.size,
              sha256: f.sha256,
            })),
          },
        },
        select: messageSelect,
      });
      await tx.conversation.update({ where: { id: data.conversationId }, data: { lastMessageAt: message.createdAt } });
      return message;
    });
    return Message.restore(row);
  }

  async save(message: Message) {
    const s = message.snapshot();
    await prisma.message.update({
      where: { id: s.id },
      data: { body: s.body, editedAt: s.editedAt, deletedAt: s.deletedAt, pinnedAt: s.pinnedAt },
    });
  }

  async toggleReaction(messageId: string, userId: string, emoji: string) {
    const key = { messageId_userId_emoji: { messageId, userId, emoji } };
    const existing = await prisma.reaction.findUnique({ where: key });
    if (existing) {
      await prisma.reaction.delete({ where: key });
      return false;
    }
    await prisma.reaction.create({ data: { messageId, userId, emoji } });
    return true;
  }

  async markDelivered(userId: string, messageIds: string[], at: Date): Promise<ReceiptChange[]> {
    const pending = await prisma.messageReceipt.findMany({
      where: { userId, messageId: { in: messageIds }, deliveredAt: null },
      select: { messageId: true, message: { select: { conversationId: true, authorId: true } } },
    });
    if (pending.length === 0) return [];
    await prisma.messageReceipt.updateMany({
      where: { userId, messageId: { in: pending.map((p) => p.messageId) }, deliveredAt: null },
      data: { deliveredAt: at },
    });
    return pending.map((p) => ({ messageId: p.messageId, conversationId: p.message.conversationId, authorId: p.message.authorId }));
  }

  async markConversationRead(userId: string, conversationId: string, at: Date): Promise<ReceiptChange[]> {
    const pending = await prisma.messageReceipt.findMany({
      where: { userId, readAt: null, message: { conversationId } },
      select: { messageId: true, message: { select: { authorId: true } } },
    });
    if (pending.length === 0) return [];
    const ids = pending.map((p) => p.messageId);
    await prisma.$transaction([
      prisma.messageReceipt.updateMany({ where: { userId, messageId: { in: ids }, deliveredAt: null }, data: { deliveredAt: at } }),
      prisma.messageReceipt.updateMany({ where: { userId, messageId: { in: ids } }, data: { readAt: at } }),
    ]);
    return pending.map((p) => ({ messageId: p.messageId, conversationId, authorId: p.message.authorId }));
  }

  async markAllDelivered(userId: string, at: Date): Promise<ReceiptChange[]> {
    const pending = await prisma.messageReceipt.findMany({
      where: { userId, deliveredAt: null },
      select: { messageId: true, message: { select: { conversationId: true, authorId: true } } },
      take: 2000,
    });
    if (pending.length === 0) return [];
    await prisma.messageReceipt.updateMany({ where: { userId, messageId: { in: pending.map((p) => p.messageId) }, deliveredAt: null }, data: { deliveredAt: at } });
    return pending.map((p) => ({ messageId: p.messageId, conversationId: p.message.conversationId, authorId: p.message.authorId }));
  }

  async viewOnceFile(messageId: string) {
    return prisma.attachment.findFirst({ where: { messageId }, select: { storageKey: true, mimeType: true } });
  }

  async consumeViewOnce(messageId: string, userId: string, at: Date) {
    // skipDuplicates et non upsert : des ouvertures simultanées ne doivent pas se heurter à la clé primaire.
    await prisma.messageUserState.createMany({ data: [{ messageId, userId }], skipDuplicates: true });
    const { count } = await prisma.messageUserState.updateMany({ where: { messageId, userId, viewedAt: null }, data: { viewedAt: at } });
    return count === 1;
  }

  async viewOnceFullyOpened(messageId: string) {
    const remaining = await prisma.messageReceipt.count({
      where: { messageId, user: { messageStates: { none: { messageId, viewedAt: { not: null } } } } },
    });
    return remaining === 0;
  }

  async removeAttachments(messageId: string) {
    const rows = await prisma.attachment.findMany({ where: { messageId }, select: { storageKey: true } });
    await prisma.attachment.deleteMany({ where: { messageId } });
    return rows.map((r) => r.storageKey);
  }

  async purgeViewOnceBefore(cutoff: Date) {
    const expired = { message: { viewOnce: true, createdAt: { lt: cutoff } } };
    const rows = await prisma.attachment.findMany({ where: expired, select: { storageKey: true } });
    await prisma.attachment.deleteMany({ where: expired });
    return rows.map((r) => r.storageKey);
  }

  async setStarred(messageId: string, userId: string, starred: boolean, at: Date) {
    await prisma.messageUserState.upsert({
      where: { messageId_userId: { messageId, userId } },
      create: { messageId, userId, starredAt: starred ? at : null },
      update: { starredAt: starred ? at : null },
    });
  }

  async hideForUser(messageIds: string[], userId: string, at: Date) {
    await prisma.$transaction(
      messageIds.map((messageId) =>
        prisma.messageUserState.upsert({
          where: { messageId_userId: { messageId, userId } },
          create: { messageId, userId, hiddenAt: at },
          update: { hiddenAt: at, starredAt: null },
        }),
      ),
    );
  }

  async unarchive(conversationId: string, userIds: string[]) {
    if (userIds.length === 0) return;
    await prisma.conversationMember.updateMany({ where: { conversationId, userId: { in: userIds } }, data: { archived: false } });
  }

  async purgeBefore(cutoff: Date) {
    const expired = { message: { createdAt: { lt: cutoff } } };
    const attachments = await prisma.attachment.findMany({ where: expired, select: { storageKey: true } });
    const [, deleted] = await prisma.$transaction([
      prisma.attachment.deleteMany({ where: expired }),
      prisma.message.deleteMany({ where: { createdAt: { lt: cutoff } } }),
    ]);
    return { messages: deleted.count, storageKeys: attachments.map((a) => a.storageKey) };
  }
}

export class PrismaUserDirectory implements UserDirectory {
  async activeUsers(ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await prisma.user.findMany({
      where: { id: { in: [...new Set(ids)] }, status: "ACTIVE" },
      select: { id: true, firstName: true, lastName: true },
    });
    return rows.map((r) => ({ id: r.id, name: fullName(r) }));
  }

  async idsByUsernames(usernames: string[]) {
    if (usernames.length === 0) return [];
    const rows = await prisma.user.findMany({ where: { username: { in: usernames }, status: "ACTIVE" }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async connectedWith(viewerId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await prisma.user.findMany({
      where: {
        id: { in: [...new Set(ids)], not: viewerId },
        memberships: { some: { leftAt: null, conversation: { members: { some: { userId: viewerId, leftAt: null } } } } },
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async sharingGroupWith(viewerId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await prisma.user.findMany({
      where: {
        id: { in: [...new Set(ids)] },
        memberships: {
          some: { leftAt: null, conversation: { type: "GROUP", members: { some: { userId: viewerId, leftAt: null } } } },
        },
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
