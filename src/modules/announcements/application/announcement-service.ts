import { DomainError } from "@/shared/domain/errors";
import { can, fullName, PERMISSIONS, type Actor } from "@/shared/domain/access";
import type { AuditLogger, Clock, RealtimePublisher } from "@/shared/application/ports";
import type { NotificationService } from "@/modules/notifications/application/notification-service";
import {
  announcementInput,
  assertCanPublish,
  canPublishSomething,
  type AnnouncementRepository,
} from "../domain/announcement";

const PRIORITY_PREFIX = { NORMAL: "", IMPORTANT: "Important · ", URGENT: "URGENT · " } as const;

export class AnnouncementService {
  constructor(
    private readonly announcements: AnnouncementRepository,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimePublisher,
    private readonly audit: AuditLogger,
    private readonly clock: Clock,
  ) {}

  canPublish(actor: Actor) {
    return canPublishSomething(actor);
  }

  list(actor: Actor, options: { archived?: boolean; query?: string } = {}) {
    const seesAllStats = can(actor, PERMISSIONS.ANNOUNCEMENTS_PUBLISH) || can(actor, PERMISSIONS.STATS_READ);
    return this.announcements.list(actor, {
      archived: options.archived ?? false,
      query: options.query,
      withStatsFor: (a) => seesAllStats || a.authorId === actor.id,
    });
  }

  pendingAcknowledgements(actor: Actor) {
    return this.announcements.pendingAcknowledgements(actor);
  }

  async publish(actor: Actor, input: unknown, ip: string | null) {
    const parsed = announcementInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation(parsed.error.issues[0]?.message ?? "Annonce invalide.");
    const departmentId = parsed.data.departmentId || null;
    assertCanPublish(actor, departmentId);
    const { id } = await this.announcements.create({ ...parsed.data, departmentId, authorId: actor.id });
    const audience = (await this.announcements.audience(departmentId)).filter((userId) => userId !== actor.id);

    await this.notifications.notify(
      audience,
      {
        type: "ANNOUNCEMENT",
        title: `${PRIORITY_PREFIX[parsed.data.priority]}${parsed.data.title}`,
        body: `Annonce de ${fullName(actor)}${parsed.data.requiresAck ? " — accusé de lecture demandé" : ""}`,
        link: `/annonces#${id}`,
      },
      parsed.data.body,
    );
    this.realtime.toUsers(audience, { type: "announcement:new", payload: { id, priority: parsed.data.priority } });
    await this.audit.record({ actorId: actor.id, action: "announcement.published", targetType: "announcement", targetId: id, ip, metadata: { priority: parsed.data.priority, departmentId, audience: audience.length } });
    return { id };
  }

  async markRead(actor: Actor, id: string) {
    await this.loadVisible(actor, id);
    await this.announcements.markRead(id, actor.id, this.clock.now());
  }

  async acknowledge(actor: Actor, id: string, ip: string | null) {
    const announcement = await this.loadVisible(actor, id);
    if (!announcement.requiresAck) throw DomainError.validation("Cette annonce ne demande pas d'accusé de lecture.");
    await this.announcements.acknowledge(id, actor.id, this.clock.now());
    await this.audit.record({ actorId: actor.id, action: "announcement.acknowledged", targetType: "announcement", targetId: id, ip });
  }

  async setArchived(actor: Actor, id: string, archived: boolean, ip: string | null) {
    const announcement = await this.announcements.findById(id);
    if (!announcement) throw DomainError.notFound("Annonce introuvable.");
    if (announcement.authorId !== actor.id && !can(actor, PERMISSIONS.ANNOUNCEMENTS_PUBLISH)) {
      throw DomainError.forbidden("Seul l'auteur ou la direction peut archiver cette annonce.");
    }
    await this.announcements.setArchived(id, archived ? this.clock.now() : null);
    await this.audit.record({ actorId: actor.id, action: archived ? "announcement.archived" : "announcement.restored", targetType: "announcement", targetId: id, ip });
  }

  private async loadVisible(actor: Actor, id: string) {
    const announcement = await this.announcements.findById(id);
    const visible =
      announcement &&
      (announcement.departmentId === null || announcement.departmentId === actor.departmentId || announcement.authorId === actor.id);
    if (!announcement || !visible) throw DomainError.notFound("Annonce introuvable.");
    return announcement;
  }
}
