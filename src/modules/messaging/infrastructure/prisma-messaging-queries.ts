import { prisma } from "@/shared/infrastructure/prisma";
import { avatarUrl, groupIconUrl } from "@/shared/domain/avatar";
import { fullName } from "@/shared/domain/access";
import { pickAvatarColor } from "@/modules/identity/domain/value-objects";
import type { Prisma } from "@/generated/prisma/client";
import { aggregateStatus } from "../domain/message";
import type {
  ConversationDetail,
  ConversationListItem,
  MessageDto,
  MessageInfo,
  MessagePage,
  MessageSearchHit,
  MessagingQueries,
  SearchFilter,
  StarredMessage,
  UserRef,
} from "../application/dto";

const userRefSelect = { id: true, firstName: true, lastName: true, username: true, avatarColor: true, avatarKey: true } as const;

const messageInclude = {
  author: { select: userRefSelect },
  replyTo: { select: { id: true, body: true, createdAt: true, deletedAt: true, author: { select: { firstName: true, lastName: true } } } },
  attachments: { select: { id: true, originalName: true, mimeType: true, size: true } },
  reactions: { select: { emoji: true, userId: true, user: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: "asc" } },
  receipts: { select: { deliveredAt: true, readAt: true } },
  userStates: { select: { userId: true, starredAt: true, viewedAt: true } },
} as const;

/** Messages visibles : conversations dont l'utilisateur est membre, envoyés depuis son arrivée. */
async function visibleMessages(userId: string): Promise<Prisma.MessageWhereInput> {
  const memberships = await prisma.conversationMember.findMany({ where: { userId, leftAt: null }, select: { conversationId: true, joinedAt: true } });
  return { OR: memberships.map((m) => ({ conversationId: m.conversationId, createdAt: { gte: m.joinedAt } })) };
}

/** Exclut les messages que l'utilisateur a supprimés pour lui seul. */
function notHiddenFor(userId: string): Prisma.MessageWhereInput {
  return { NOT: { userStates: { some: { userId, hiddenAt: { not: null } } } } };
}

type MessageRow = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

function toUserRef(user: { id: string; firstName: string; lastName: string; username: string; avatarColor: string; avatarKey: string | null }): UserRef {
  return { id: user.id, name: fullName(user), username: user.username, avatarColor: user.avatarColor, avatarUrl: avatarUrl(user.id, user.avatarKey) };
}

/** `visibleFrom` : date d'arrivée du lecteur ; une citation plus ancienne n'est pas transmise. */
function toMessageDto(row: MessageRow, viewerId: string, visibleFrom?: Date): MessageDto {
  const deleted = row.deletedAt !== null;
  const reactions = new Map<string, { count: number; mine: boolean; names: string[] }>();
  for (const r of row.reactions) {
    const entry = reactions.get(r.emoji) ?? { count: 0, mine: false, names: [] };
    entry.count++;
    entry.mine ||= r.userId === viewerId;
    entry.names.push(fullName(r.user));
    reactions.set(r.emoji, entry);
  }
  return {
    id: row.id,
    conversationId: row.conversationId,
    author: toUserRef(row.author),
    kind: row.kind,
    body: deleted ? "" : row.body,
    replyTo: row.replyTo && !(visibleFrom && row.replyTo.createdAt < visibleFrom)
      ? {
          id: row.replyTo.id,
          authorName: fullName(row.replyTo.author),
          body: row.replyTo.deletedAt ? "" : row.replyTo.body.slice(0, 160),
          deleted: row.replyTo.deletedAt !== null,
        }
      : null,
    attachments: deleted || row.viewOnce
      ? []
      : row.attachments.map((a) => ({ id: a.id, name: a.originalName, mimeType: a.mimeType, size: a.size, isImage: a.mimeType.startsWith("image/") })),
    reactions: deleted ? [] : [...reactions].map(([emoji, v]) => ({ emoji, ...v })),
    pinned: row.pinnedAt !== null,
    forwarded: row.forwarded,
    viewOnce: row.viewOnce
      ? {
          kind: row.kind === "IMAGE" ? "image" : "voice",
          opened: row.userStates.some((s) => s.userId === viewerId && s.viewedAt !== null),
          openedBy: row.userStates.filter((s) => s.viewedAt !== null).length,
          available: row.attachments.length > 0,
        }
      : null,
    starred: row.userStates.some((s) => s.userId === viewerId && s.starredAt !== null),
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    status: aggregateStatus(row.receipts),
    deliveredBy: row.receipts.filter((r) => r.deliveredAt || r.readAt).length,
    readBy: row.receipts.filter((r) => r.readAt).length,
    recipients: row.receipts.length,
  };
}

function previewOf(message: { body: string; kind: string; viewOnce: boolean; deletedAt: Date | null; attachments: { originalName: string; mimeType: string }[] }): string {
  if (message.deletedAt) return "Message supprimé";
  if (message.viewOnce) return message.kind === "IMAGE" ? "📷 Photo à vue unique" : "🎤 Message vocal à écoute unique";
  if (message.body) return message.body.replace(/\s+/g, " ").slice(0, 120);
  const file = message.attachments[0];
  if (!file) return "";
  if (file.mimeType.startsWith("image/")) return "📷 Image";
  return file.mimeType.startsWith("audio/") ? "🎤 Message vocal" : `📎 ${file.originalName}`;
}

export class PrismaMessagingQueries implements MessagingQueries {
  async listConversations(userId: string): Promise<ConversationListItem[]> {
    const [memberships, unreadRows] = await Promise.all([
      prisma.conversationMember.findMany({
        where: { userId, leftAt: null },
        orderBy: { conversation: { lastMessageAt: "desc" } },
        take: 300,
        include: {
          conversation: {
            include: {
              members: { where: { leftAt: null }, select: { user: { select: userRefSelect } } },
              messages: {
                where: notHiddenFor(userId),
                orderBy: { createdAt: "desc" },
                take: 1,
                select: {
                  receipts: { select: { deliveredAt: true, readAt: true } },
                  body: true,
                  kind: true,
                  viewOnce: true,
                  deletedAt: true,
                  authorId: true,
                  createdAt: true,
                  author: { select: { firstName: true, lastName: true } },
                  attachments: { select: { originalName: true, mimeType: true }, take: 1 },
                },
              },
            },
          },
        },
      }),
      prisma.$queryRaw<{ conversationId: string; n: bigint }[]>`
        SELECT m.conversation_id AS conversationId, COUNT(*) AS n
        FROM message_receipts r
        JOIN messages m ON m.id = r.message_id
        JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = r.user_id
        WHERE r.user_id = ${userId} AND r.read_at IS NULL AND m.deleted_at IS NULL AND m.created_at >= cm.joined_at
        GROUP BY m.conversation_id`,
    ]);
    const unread = new Map(unreadRows.map((r) => [r.conversationId, Number(r.n)]));

    return memberships.map(({ conversation: c, pinned, muted, archived, joinedAt }) => {
      const peer = c.type === "DIRECT" ? c.members.find((m) => m.user.id !== userId)?.user : undefined;
      // Dernier message antérieur à l'arrivée : ni aperçu ni date d'activité.
      const last = c.messages[0] && c.messages[0].createdAt >= joinedAt ? c.messages[0] : undefined;
      return {
        id: c.id,
        type: c.type,
        title: c.type === "GROUP" ? c.title ?? "Groupe" : peer ? fullName(peer) : "Conversation",
        avatarColor: peer?.avatarColor ?? pickAvatarColor(c.id),
        avatarUrl: peer ? avatarUrl(peer.id, peer.avatarKey) : groupIconUrl(c.id, c.avatarKey),
        peerId: peer?.id ?? null,
        memberCount: c.members.length,
        pinned,
        muted,
        archived,
        unread: unread.get(c.id) ?? 0,
        lastMessageAt: (last ? c.lastMessageAt : joinedAt).toISOString(),
        lastMessage: last
          ? {
              preview: previewOf(last),
              authorName: last.author.firstName,
              mine: last.authorId === userId,
              createdAt: last.createdAt.toISOString(),
              status: aggregateStatus(last.receipts),
            }
          : null,
      };
    });
  }

  async conversationDetail(conversationId: string, userId: string): Promise<ConversationDetail | null> {
    const c = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        members: {
          where: { leftAt: null },
          orderBy: { joinedAt: "asc" },
          include: { user: { select: { ...userRefSelect, jobTitle: true, lastSeenAt: true, department: { select: { name: true } } } } },
        },
      },
    });
    const me = c?.members.find((m) => m.userId === userId);
    if (!c || !me) return null;
    const peer = c.type === "DIRECT" ? c.members.find((m) => m.userId !== userId)?.user : undefined;
    return {
      id: c.id,
      type: c.type,
      title: c.type === "GROUP" ? c.title ?? "Groupe" : peer ? fullName(peer) : "Conversation",
      description: c.description,
      rules: c.rules,
      avatarColor: peer?.avatarColor ?? pickAvatarColor(c.id),
      avatarUrl: peer ? avatarUrl(peer.id, peer.avatarKey) : groupIconUrl(c.id, c.avatarKey),
      peer: peer ? { ...toUserRef(peer), jobTitle: peer.jobTitle, departmentName: peer.department?.name ?? null, lastSeenAt: peer.lastSeenAt?.toISOString() ?? null } : null,
      members: c.members.map((m) => ({ ...toUserRef(m.user), role: m.role, jobTitle: m.user.jobTitle })),
      myRole: me.role,
      historyLimited: me.joinedAt.getTime() > c.createdAt.getTime() + 1000,
      joinedAt: me.joinedAt.toISOString(),
      canManage: c.type === "GROUP" && me.role !== "MEMBER",
      onlyAdminsCanSend: c.onlyAdminsCanSend,
      canSend: !c.onlyAdminsCanSend || me.role !== "MEMBER",
      pinned: me.pinned,
      muted: me.muted,
    };
  }

  async messages(conversationId: string, userId: string, options: { before?: string; limit: number; pinnedOnly?: boolean }): Promise<MessagePage> {
    const member = await prisma.conversationMember.findUnique({ where: { conversationId_userId: { conversationId, userId } }, select: { joinedAt: true } });
    if (!member) return { messages: [], hasMore: false };
    const visibleFrom = member.joinedAt;
    const rows = await prisma.message.findMany({
      where: { conversationId, createdAt: { gte: visibleFrom }, ...notHiddenFor(userId), ...(options.pinnedOnly ? { pinnedAt: { not: null }, deletedAt: null } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: options.limit + 1,
      ...(options.before ? { cursor: { id: options.before }, skip: 1 } : {}),
      include: messageInclude,
    });
    const hasMore = rows.length > options.limit;
    const messages = rows.slice(0, options.limit).reverse().map((row) => toMessageDto(row, userId, visibleFrom));
    if (options.before || options.pinnedOnly) return { messages, hasMore };

    // Ouverture de la discussion : où commencent les messages non lus (avant marquage comme lus).
    const unreadWhere = { userId, readAt: null, message: { conversationId, deletedAt: null, createdAt: { gte: visibleFrom } } };
    const [first, count] = await Promise.all([
      prisma.messageReceipt.findFirst({ where: unreadWhere, orderBy: { message: { createdAt: "asc" } }, select: { messageId: true } }),
      prisma.messageReceipt.count({ where: unreadWhere }),
    ]);
    return { messages, hasMore, unread: first ? { firstId: first.messageId, count } : null };
  }

  async message(messageId: string, viewerId: string) {
    const row = await prisma.message.findUnique({ where: { id: messageId }, include: messageInclude });
    return row ? toMessageDto(row, viewerId) : null;
  }

  async search(userId: string, filter: SearchFilter): Promise<MessageSearchHit[]> {
    const rows = await prisma.message.findMany({
      where: {
        AND: [await visibleMessages(userId)],
        ...(filter.conversationId ? { conversationId: filter.conversationId } : {}),
        deletedAt: null,
        kind: { not: "SYSTEM" },
        ...notHiddenFor(userId),
        body: { contains: filter.query.trim() },
        createdAt: { gte: filter.from, lte: filter.to },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        conversationId: true,
        body: true,
        createdAt: true,
        author: { select: { firstName: true, lastName: true } },
        conversation: {
          select: { type: true, title: true, members: { where: { leftAt: null }, select: { user: { select: { id: true, firstName: true, lastName: true } } } } },
        },
      },
    });
    return rows.map((row) => {
      const peer = row.conversation.members.find((m) => m.user.id !== userId)?.user;
      return {
        id: row.id,
        conversationId: row.conversationId,
        conversationTitle: row.conversation.type === "GROUP" ? row.conversation.title ?? "Groupe" : peer ? fullName(peer) : "Conversation",
        authorName: fullName(row.author),
        body: row.body.slice(0, 300),
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  async starred(userId: string): Promise<StarredMessage[]> {
    const rows = await prisma.message.findMany({
      where: {
        userStates: { some: { userId, starredAt: { not: null }, hiddenAt: null } },
        deletedAt: null,
        AND: [await visibleMessages(userId)],
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        ...messageInclude,
        conversation: {
          select: { type: true, title: true, members: { where: { leftAt: null }, select: { joinedAt: true, user: { select: { id: true, firstName: true, lastName: true } } } } },
        },
      },
    });
    return rows.map((row) => {
      const peer = row.conversation.members.find((m) => m.user.id !== userId)?.user;
      const visibleFrom = row.conversation.members.find((m) => m.user.id === userId)?.joinedAt;
      return {
        ...toMessageDto(row, userId, visibleFrom),
        conversationTitle: row.conversation.type === "GROUP" ? row.conversation.title ?? "Groupe" : peer ? fullName(peer) : "Conversation",
      };
    });
  }

  async receipts(messageId: string): Promise<MessageInfo> {
    const rows = await prisma.messageReceipt.findMany({ where: { messageId }, include: { user: { select: userRefSelect } } });
    const info: MessageInfo = { read: [], delivered: [], pending: [] };
    for (const r of rows) {
      const user = toUserRef(r.user);
      if (r.readAt) info.read.push({ user, at: r.readAt.toISOString() });
      else if (r.deliveredAt) info.delivered.push({ user, at: r.deliveredAt.toISOString() });
      else info.pending.push(user);
    }
    info.read.sort((a, b) => b.at.localeCompare(a.at));
    info.delivered.sort((a, b) => b.at.localeCompare(a.at));
    return info;
  }

  async managedGroups(userId: string) {
    const rows = await prisma.conversation.findMany({
      where: { type: "GROUP", members: { some: { userId, leftAt: null, role: { in: ["OWNER", "ADMIN"] } } } },
      orderBy: { title: "asc" },
      select: { id: true, title: true },
    });
    return rows.map((r) => ({ id: r.id, title: r.title ?? "Groupe" }));
  }

  async groupsOf(userId: string) {
    const rows = await prisma.conversation.findMany({
      where: { type: "GROUP", members: { some: { userId, leftAt: null } } },
      select: { id: true, title: true, members: { where: { leftAt: null }, select: { userId: true } } },
    });
    return rows.map((r) => ({ id: r.id, title: r.title ?? "Groupe", memberIds: r.members.map((m) => m.userId) }));
  }

  async unreadTotal(userId: string) {
    const [row] = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n
      FROM message_receipts r
      JOIN messages m ON m.id = r.message_id
      JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = r.user_id
      WHERE r.user_id = ${userId} AND r.read_at IS NULL AND m.deleted_at IS NULL AND m.created_at >= cm.joined_at`;
    return Number(row?.n ?? 0);
  }
}
