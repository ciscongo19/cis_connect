import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { assertCan, PERMISSIONS, type Actor } from "@/shared/domain/access";
import type { AuditLogger, Clock } from "@/shared/application/ports";
import type { NotificationService } from "@/modules/notifications/application/notification-service";
import type { UserRef } from "@/modules/messaging/application/dto";
import {
  assertJoinable,
  generateMeetingCode,
  INSTANT_MEETING_MINUTES,
  isMeetingCode,
  MEETING_REMINDER_MS,
  meetingState,
  normalizeMeetingDetails,
  type MeetingDetails,
  type MeetingState,
} from "../domain/meeting";

const scheduleInput = z.object({
  title: z.string(),
  description: z.string().nullish(),
  startsAt: z.string(),
  durationMinutes: z.number(),
  allowGuests: z.boolean().optional(),
});

/** Réglages modifiables pendant la réunion par l'organisateur. */
export interface MeetingSettings {
  allowGuests: boolean;
  reactionsEnabled: boolean;
  chatEnabled: boolean;
}

export interface MeetingRecord extends MeetingDetails, MeetingSettings {
  id: string;
  code: string;
  hostId: string;
  host: UserRef;
  remindedAt: Date | null;
  cancelledAt: Date | null;
  endedAt: Date | null;
}

export interface MeetingRepository {
  create(data: MeetingDetails & { code: string; hostId: string; allowGuests?: boolean }): Promise<MeetingRecord>;
  findByCode(code: string): Promise<MeetingRecord | null>;
  findById(id: string): Promise<MeetingRecord | null>;
  listByHost(hostId: string, since: Date): Promise<MeetingRecord[]>;
  update(id: string, data: Partial<MeetingDetails & MeetingSettings> & { remindedAt?: Date | null; cancelledAt?: Date | null; endedAt?: Date | null }): Promise<MeetingRecord>;
  /** Réunions proches de leur début dont l'organisateur n'a pas encore été prévenu. */
  dueReminders(from: Date, until: Date): Promise<MeetingRecord[]>;
}

export interface MeetingDto {
  id: string;
  code: string;
  title: string;
  description: string | null;
  startsAt: string;
  durationMinutes: number;
  host: UserRef;
  isHost: boolean;
  state: MeetingState;
  allowGuests: boolean;
}

/** Ce qu'une personne ayant le lien peut voir avant d'entrer, même sans compte. */
export interface MeetingPublicInfo {
  id: string;
  code: string;
  title: string;
  description: string | null;
  startsAt: string;
  durationMinutes: number;
  hostName: string;
  state: MeetingState;
  allowGuests: boolean;
}

export class MeetingService {
  constructor(
    private readonly meetings: MeetingRepository,
    private readonly notifications: NotificationService,
    private readonly audit: AuditLogger,
    private readonly clock: Clock,
  ) {}

  private toDto(record: MeetingRecord, viewerId: string): MeetingDto {
    return {
      id: record.id,
      code: record.code,
      title: record.title,
      description: record.description,
      startsAt: record.startsAt.toISOString(),
      durationMinutes: record.durationMinutes,
      host: record.host,
      isHost: record.hostId === viewerId,
      state: meetingState(record, this.clock.now()),
      allowGuests: record.allowGuests,
    };
  }

  private async load(code: string): Promise<MeetingRecord> {
    const record = isMeetingCode(code) ? await this.meetings.findByCode(code) : null;
    if (!record) throw DomainError.notFound("Réunion introuvable. Vérifiez le lien.");
    return record;
  }

  private async loadAsHost(actor: Actor, code: string): Promise<MeetingRecord> {
    const record = await this.load(code);
    if (record.hostId !== actor.id) throw DomainError.forbidden("Seul l'organisateur peut modifier cette réunion.");
    return record;
  }

  private async persist(actor: Actor, details: MeetingDetails, ip: string | null, allowGuests?: boolean): Promise<MeetingDto> {
    let code = generateMeetingCode();
    while (await this.meetings.findByCode(code)) code = generateMeetingCode();
    const record = await this.meetings.create({ ...details, code, hostId: actor.id, allowGuests });
    await this.audit.record({ actorId: actor.id, action: "meeting.created", targetType: "meeting", targetId: record.id, ip, metadata: { title: details.title } });
    return this.toDto(record, actor.id);
  }

  async schedule(actor: Actor, input: unknown, ip: string | null): Promise<MeetingDto> {
    assertCan(actor, PERMISSIONS.MEETINGS_CREATE, "Vous n'êtes pas autorisé à organiser des réunions.");
    const parsed = scheduleInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données de la réunion invalides.");
    return this.persist(actor, normalizeMeetingDetails({ ...parsed.data, startsAt: new Date(parsed.data.startsAt) }, this.clock.now()), ip, parsed.data.allowGuests);
  }

  /** « Nouvelle réunion » : commence tout de suite, le lien est prêt à être partagé. */
  async startInstant(actor: Actor, ip: string | null): Promise<MeetingDto> {
    assertCan(actor, PERMISSIONS.MEETINGS_CREATE, "Vous n'êtes pas autorisé à organiser des réunions.");
    const now = this.clock.now();
    return this.persist(actor, normalizeMeetingDetails({ title: `Réunion de ${actor.firstName}`, startsAt: now, durationMinutes: INSTANT_MEETING_MINUTES }, now), ip);
  }

  /** Réunions organisées par l'utilisateur : à venir, puis celles du dernier mois. */
  async list(actor: Actor): Promise<MeetingDto[]> {
    const since = new Date(this.clock.now().getTime() - 30 * 86_400_000);
    const rows = await this.meetings.listByHost(actor.id, since);
    return rows.map((row) => this.toDto(row, actor.id));
  }

  /** Avoir le lien suffit : tout utilisateur connecté de l'application peut consulter puis rejoindre. */
  async get(actor: Actor, code: string): Promise<MeetingDto> {
    return this.toDto(await this.load(code), actor.id);
  }

  async reschedule(actor: Actor, code: string, input: unknown): Promise<MeetingDto> {
    const record = await this.loadAsHost(actor, code);
    if (record.cancelledAt) throw DomainError.conflict("Cette réunion a été annulée.");
    const parsed = scheduleInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données de la réunion invalides.");
    const details = normalizeMeetingDetails({ ...parsed.data, startsAt: new Date(parsed.data.startsAt) }, this.clock.now());
    const allowGuests = parsed.data.allowGuests ?? record.allowGuests;
    return this.toDto(await this.meetings.update(record.id, { ...details, allowGuests, remindedAt: null }), actor.id);
  }

  async cancel(actor: Actor, code: string, ip: string | null): Promise<void> {
    const record = await this.loadAsHost(actor, code);
    if (record.cancelledAt) return;
    await this.meetings.update(record.id, { cancelledAt: this.clock.now() });
    await this.audit.record({ actorId: actor.id, action: "meeting.cancelled", targetType: "meeting", targetId: record.id, ip });
  }

  /** Page d'entrée de la réunion : le lien suffit, y compris pour une personne extérieure. */
  async publicInfo(code: string): Promise<MeetingPublicInfo> {
    const record = await this.load(code);
    return {
      id: record.id,
      code: record.code,
      title: record.title,
      description: record.description,
      startsAt: record.startsAt.toISOString(),
      durationMinutes: record.durationMinutes,
      hostName: record.host.name,
      state: meetingState(record, this.clock.now()),
      allowGuests: record.allowGuests,
    };
  }

  /** Autorise l'entrée dans la salle (serveur temps réel) : réunion existante, ni annulée ni terminée. */
  async roomContext(code: string): Promise<MeetingRecord> {
    const record = await this.load(code);
    assertJoinable(record, this.clock.now());
    return record;
  }

  /** Même contrôle à l'entrée effective dans la salle : la réunion a pu être terminée entre-temps. */
  async roomContextById(meetingId: string): Promise<MeetingRecord> {
    const record = await this.meetings.findById(meetingId);
    if (!record) throw DomainError.notFound("Réunion introuvable. Vérifiez le lien.");
    assertJoinable(record, this.clock.now());
    return record;
  }

  async updateRoomSettings(meetingId: string, settings: Partial<MeetingSettings>): Promise<void> {
    await this.meetings.update(meetingId, settings);
  }

  /** « Terminer pour tous » : le lien ne permet plus d'entrer. */
  async endRoom(meetingId: string, actorId: string, ip: string | null): Promise<void> {
    await this.meetings.update(meetingId, { endedAt: this.clock.now() });
    await this.recordRoomAction(actorId, "meeting.ended", meetingId, ip);
  }

  /** Décisions de l'organisateur conservées au journal d'audit (admission d'un externe, exclusion…). */
  async recordRoomAction(actorId: string, action: string, meetingId: string, ip: string | null, metadata?: Record<string, unknown>): Promise<void> {
    await this.audit.record({ actorId, action, targetType: "meeting", targetId: meetingId, ip, metadata });
  }

  /** Rappel à l'organisateur quelques minutes avant le début ; appelé chaque minute par le serveur. */
  async sendReminders(): Promise<void> {
    const now = this.clock.now();
    const due = await this.meetings.dueReminders(now, new Date(now.getTime() + MEETING_REMINDER_MS));
    for (const meeting of due) {
      await this.meetings.update(meeting.id, { remindedAt: now });
      await this.notifications.notify([meeting.hostId], { type: "SYSTEM", title: `Votre réunion « ${meeting.title} » commence bientôt`, link: `/reunions/${meeting.code}` });
    }
  }
}
