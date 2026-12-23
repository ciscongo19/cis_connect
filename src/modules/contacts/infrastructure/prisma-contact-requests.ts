import { prisma } from "@/shared/infrastructure/prisma";
import { fullName } from "@/shared/domain/access";
import { avatarUrl, groupIconUrl } from "@/shared/domain/avatar";
import { pickAvatarColor } from "@/modules/identity/domain/value-objects";
import { ContactRequest, type ContactRequestKind, type ContactRequestRepository, type NewContactRequest } from "../domain/contact-request";
import type { ContactQueries, DiscoverableGroup, RelationStatus, RequestDto } from "../application/dto";

const userSelect = { id: true, firstName: true, lastName: true, username: true, avatarColor: true, avatarKey: true, jobTitle: true } as const;

type UserRow = { id: string; firstName: string; lastName: string; username: string; avatarColor: string; avatarKey: string | null; jobTitle: string | null };

const toParty = (u: UserRow) => ({ id: u.id, name: fullName(u), username: u.username, avatarColor: u.avatarColor, avatarUrl: avatarUrl(u.id, u.avatarKey), jobTitle: u.jobTitle });

export class PrismaContactRequestRepository implements ContactRequestRepository {
  async findById(id: string) {
    const row = await prisma.contactRequest.findUnique({ where: { id } });
    return row ? ContactRequest.restore(row) : null;
  }

  async findPending(criteria: { kind: ContactRequestKind; fromUserId?: string; toUserId?: string | null; conversationId?: string | null }) {
    const row = await prisma.contactRequest.findFirst({ where: { status: "PENDING", ...criteria } });
    return row ? ContactRequest.restore(row) : null;
  }

  countPendingSent(userId: string) {
    return prisma.contactRequest.count({ where: { fromUserId: userId, status: "PENDING" } });
  }

  async create(data: NewContactRequest) {
    return ContactRequest.restore(await prisma.contactRequest.create({ data }));
  }

  async save(request: ContactRequest) {
    const { id, status, respondedById, respondedAt } = request.snapshot();
    await prisma.contactRequest.update({ where: { id }, data: { status, respondedById, respondedAt } });
  }
}

export class PrismaContactQueries implements ContactQueries {
  /** Groupes dont l'utilisateur est administrateur. */
  private async managedGroupIds(userId: string): Promise<string[]> {
    const rows = await prisma.conversationMember.findMany({
      where: { userId, leftAt: null, role: { in: ["OWNER", "ADMIN"] }, conversation: { type: "GROUP" } },
      select: { conversationId: true },
    });
    return rows.map((r) => r.conversationId);
  }

  private async incomingWhere(userId: string) {
    const managed = await this.managedGroupIds(userId);
    return {
      status: "PENDING" as const,
      OR: [
        { kind: { in: ["DIRECT", "GROUP_INVITE"] as ContactRequestKind[] }, toUserId: userId },
        { kind: "GROUP_JOIN" as const, fromUserId: { not: userId }, conversationId: { in: managed } },
      ],
    };
  }

  async requests(userId: string): Promise<{ incoming: RequestDto[]; outgoing: RequestDto[] }> {
    const include = {
      fromUser: { select: userSelect },
      toUser: { select: userSelect },
      conversation: {
        select: {
          id: true,
          title: true,
          _count: { select: { members: { where: { leftAt: null } } } },
          members: { where: { leftAt: null, role: { not: "MEMBER" } }, select: { user: { select: { firstName: true, lastName: true } } } },
        },
      },
    } as const;
    const [incoming, outgoing] = await Promise.all([
      prisma.contactRequest.findMany({ where: await this.incomingWhere(userId), include, orderBy: { createdAt: "desc" }, take: 200 }),
      prisma.contactRequest.findMany({ where: { fromUserId: userId, status: "PENDING" }, include, orderBy: { createdAt: "desc" }, take: 200 }),
    ]);
    const toDto = (row: (typeof incoming)[number]): RequestDto => ({
      id: row.id,
      kind: row.kind,
      message: row.message,
      createdAt: row.createdAt.toISOString(),
      from: toParty(row.fromUser),
      to: row.toUser ? toParty(row.toUser) : null,
      group: row.conversation
        ? {
            id: row.conversation.id,
            title: row.conversation.title ?? "Groupe",
            avatarColor: pickAvatarColor(row.conversation.id),
            memberCount: row.conversation._count.members,
            managers: row.conversation.members.map((m) => fullName(m.user)),
          }
        : null,
    });
    return { incoming: incoming.map(toDto), outgoing: outgoing.map(toDto) };
  }

  async pendingIncomingCount(userId: string) {
    return prisma.contactRequest.count({ where: await this.incomingWhere(userId) });
  }

  async relations(userId: string): Promise<Record<string, RelationStatus>> {
    const [directs, groupMates, pending] = await Promise.all([
      prisma.conversationMember.findMany({
        where: { leftAt: null, userId: { not: userId }, conversation: { type: "DIRECT", members: { some: { userId, leftAt: null } } } },
        select: { userId: true },
      }),
      prisma.conversationMember.findMany({
        where: { leftAt: null, userId: { not: userId }, conversation: { type: "GROUP", members: { some: { userId, leftAt: null } } } },
        select: { userId: true },
        distinct: ["userId"],
      }),
      prisma.contactRequest.findMany({
        where: { kind: "DIRECT", status: "PENDING", OR: [{ fromUserId: userId }, { toUserId: userId }] },
        select: { id: true, fromUserId: true, toUserId: true },
      }),
    ]);
    const result: Record<string, RelationStatus> = {};
    for (const m of groupMates) result[m.userId] = { state: "connected" };
    for (const m of directs) result[m.userId] = { state: "connected" };
    for (const r of pending) {
      const other = r.fromUserId === userId ? r.toUserId! : r.fromUserId;
      if (result[other]) continue;
      result[other] = { state: r.fromUserId === userId ? "outgoing" : "incoming", requestId: r.id };
    }
    return result;
  }

  async discoverGroups(userId: string, query?: string): Promise<DiscoverableGroup[]> {
    const q = query?.trim();
    const rows = await prisma.conversation.findMany({
      where: { type: "GROUP", ...(q ? { OR: [{ title: { contains: q } }, { description: { contains: q } }] } : {}) },
      orderBy: { lastMessageAt: "desc" },
      take: 300,
      select: {
        id: true,
        title: true,
        description: true,
        avatarKey: true,
        lastMessageAt: true,
        members: { where: { leftAt: null }, select: { userId: true, role: true, user: { select: { firstName: true, lastName: true } } } },
        requests: {
          where: { status: "PENDING", OR: [{ kind: "GROUP_JOIN", fromUserId: userId }, { kind: "GROUP_INVITE", toUserId: userId }] },
          select: { id: true, kind: true },
        },
      },
    });
    return rows.map((g) => {
      const me = g.members.find((m) => m.userId === userId);
      const request = g.requests[0];
      const owner = g.members.find((m) => m.role === "OWNER");
      return {
        id: g.id,
        title: g.title ?? "Groupe",
        description: g.description,
        avatarColor: pickAvatarColor(g.id),
        avatarUrl: groupIconUrl(g.id, g.avatarKey),
        memberCount: g.members.length,
        ownerName: owner ? fullName(owner.user) : null,
        managerNames: g.members.filter((m) => m.role !== "MEMBER").map((m) => fullName(m.user)),
        lastMessageAt: g.lastMessageAt.toISOString(),
        status: me
          ? { state: me.role === "MEMBER" ? "member" : "manager" }
          : request
            ? { state: request.kind === "GROUP_JOIN" ? "requested" : "invited", requestId: request.id }
            : { state: "none" },
      };
    });
  }

  connected(a: string, b: string): Promise<boolean> {
    return this.shared(a, b);
  }

  sharesGroup(a: string, b: string): Promise<boolean> {
    return this.shared(a, b, "GROUP");
  }

  private async shared(a: string, b: string, type?: "GROUP"): Promise<boolean> {
    const count = await prisma.conversation.count({
      where: { type, AND: [{ members: { some: { userId: a, leftAt: null } } }, { members: { some: { userId: b, leftAt: null } } }] },
    });
    return count > 0;
  }
}
