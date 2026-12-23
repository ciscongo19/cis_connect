import { prisma } from "@/shared/infrastructure/prisma";
import { avatarUrl } from "@/shared/domain/avatar";
import { fullName } from "@/shared/domain/access";
import type { Prisma } from "@/generated/prisma/client";
import type { MeetingRecord, MeetingRepository } from "../application/meeting-service";

const include = {
  host: { select: { id: true, firstName: true, lastName: true, username: true, avatarColor: true, avatarKey: true } },
} as const;

type Row = Prisma.MeetingGetPayload<{ include: typeof include }>;

function toRecord(row: Row): MeetingRecord {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    startsAt: row.startsAt,
    durationMinutes: row.durationMinutes,
    hostId: row.hostId,
    host: { id: row.host.id, name: fullName(row.host), username: row.host.username, avatarColor: row.host.avatarColor, avatarUrl: avatarUrl(row.host.id, row.host.avatarKey) },
    remindedAt: row.remindedAt,
    cancelledAt: row.cancelledAt,
    endedAt: row.endedAt,
    allowGuests: row.allowGuests,
    reactionsEnabled: row.reactionsEnabled,
    chatEnabled: row.chatEnabled,
  };
}

export class PrismaMeetingRepository implements MeetingRepository {
  async create(data: Parameters<MeetingRepository["create"]>[0]) {
    return toRecord(await prisma.meeting.create({ data, include }));
  }

  async findByCode(code: string) {
    const row = await prisma.meeting.findUnique({ where: { code }, include });
    return row ? toRecord(row) : null;
  }

  async findById(id: string) {
    const row = await prisma.meeting.findUnique({ where: { id }, include });
    return row ? toRecord(row) : null;
  }

  async listByHost(hostId: string, since: Date) {
    const rows = await prisma.meeting.findMany({ where: { hostId, startsAt: { gte: since } }, orderBy: { startsAt: "desc" }, take: 100, include });
    return rows.map(toRecord);
  }

  async update(id: string, data: Parameters<MeetingRepository["update"]>[1]) {
    return toRecord(await prisma.meeting.update({ where: { id }, data, include }));
  }

  async dueReminders(from: Date, until: Date) {
    const rows = await prisma.meeting.findMany({ where: { remindedAt: null, cancelledAt: null, endedAt: null, startsAt: { gt: from, lte: until } }, take: 100, include });
    return rows.map(toRecord);
  }
}
