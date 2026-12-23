import { DomainError } from "@/shared/domain/errors";
import { assertCan, PERMISSIONS, type Actor } from "@/shared/domain/access";
import type { AuditLogger, Clock, RealtimePublisher } from "@/shared/application/ports";
import { MIME_BY_EXTENSION, validateFile, type FileStorage, type IncomingFile } from "@/modules/documents/domain/file-policy";
import type { UserRef } from "@/modules/messaging/application/dto";
import type { MessagingService } from "@/modules/messaging/application/messaging-service";
import { isStatusBackground, normalizeStatusText, STATUS_IMAGE_POLICY, STATUS_TTL_MS, type StatusBackground } from "../domain/status";

export interface StatusRecord {
  id: string;
  authorId: string;
  authorName: string;
  text: string | null;
  background: string | null;
  storageKey: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export interface StatusItemDto {
  id: string;
  text: string | null;
  background: StatusBackground | null;
  mediaUrl: string | null;
  createdAt: string;
  expiresAt: string;
  viewed: boolean;
  /** Nombre de personnes qui l'ont vu (statuts de l'utilisateur uniquement). */
  viewCount: number | null;
}

export interface StatusAuthorDto {
  author: UserRef;
  items: StatusItemDto[];
  unseen: number;
}

export interface StatusFeed {
  mine: StatusItemDto[];
  others: StatusAuthorDto[];
}

export interface StatusRepository {
  create(data: { authorId: string; text: string | null; background: string | null; storageKey: string | null; mimeType: string | null; expiresAt: Date }): Promise<StatusRecord>;
  /** Statut encore actif et visible par cet utilisateur (auteur, ou discussion/groupe en commun). */
  findVisible(id: string, viewerId: string, now: Date): Promise<StatusRecord | null>;
  feed(viewerId: string, now: Date): Promise<StatusFeed>;
  unseenCount(viewerId: string, now: Date): Promise<number>;
  recordView(statusId: string, userId: string, at: Date): Promise<void>;
  viewers(statusId: string): Promise<{ user: UserRef; at: string }[]>;
  remove(id: string): Promise<void>;
  /** Personnes ayant une discussion ou un groupe en commun avec l'auteur. */
  audience(authorId: string): Promise<string[]>;
  /** Supprime les statuts expirés ; renvoie les fichiers à effacer. */
  purgeExpired(now: Date): Promise<string[]>;
}

export class StatusService {
  constructor(
    private readonly statuses: StatusRepository,
    private readonly storage: FileStorage,
    private readonly messaging: MessagingService,
    private readonly realtime: RealtimePublisher,
    private readonly audit: AuditLogger,
    private readonly clock: Clock,
  ) {}

  feed(actor: Actor) {
    return this.statuses.feed(actor.id, this.clock.now());
  }

  unseenCount(actor: Actor) {
    return this.statuses.unseenCount(actor.id, this.clock.now());
  }

  private async announce(authorId: string) {
    this.realtime.toUsers([authorId, ...(await this.statuses.audience(authorId))], { type: "statuses:updated", payload: {} });
  }

  async publish(actor: Actor, input: { text?: string | null; background?: unknown; file?: IncomingFile | null }, ip: string | null): Promise<void> {
    assertCan(actor, PERMISSIONS.STATUSES_PUBLISH, "Vous n'êtes pas autorisé à publier des statuts.");
    const text = normalizeStatusText(input.text, Boolean(input.file));
    const image = input.file ? validateFile(input.file, STATUS_IMAGE_POLICY) : null;
    const stored = image ? await this.storage.save(image.bytes, image.extension) : null;
    let id: string;
    try {
      const status = await this.statuses.create({
        authorId: actor.id,
        text,
        background: image ? null : isStatusBackground(input.background) ? input.background : "violet",
        storageKey: stored?.storageKey ?? null,
        mimeType: image?.mimeType ?? null,
        expiresAt: new Date(this.clock.now().getTime() + STATUS_TTL_MS),
      });
      id = status.id;
    } catch (error) {
      if (stored) await this.storage.remove(stored.storageKey).catch(() => {});
      throw error;
    }
    await this.audit.record({ actorId: actor.id, action: "status.published", targetType: "status", targetId: id, ip });
    await this.announce(actor.id);
  }

  private async loadVisible(actor: Actor, id: string): Promise<StatusRecord> {
    const status = await this.statuses.findVisible(id, actor.id, this.clock.now());
    if (!status) throw DomainError.notFound("Ce statut n'est plus disponible.");
    return status;
  }

  async markViewed(actor: Actor, id: string): Promise<void> {
    const status = await this.loadVisible(actor, id);
    if (status.authorId === actor.id) return;
    await this.statuses.recordView(id, actor.id, this.clock.now());
    this.realtime.toUsers([status.authorId, actor.id], { type: "statuses:updated", payload: {} });
  }

  /** « Vu par » : réservé à l'auteur du statut. */
  async viewers(actor: Actor, id: string) {
    const status = await this.loadVisible(actor, id);
    if (status.authorId !== actor.id) throw DomainError.forbidden("Seul l'auteur voit qui a consulté son statut.");
    return this.statuses.viewers(id);
  }

  async readMedia(actor: Actor, id: string) {
    const status = await this.loadVisible(actor, id);
    if (!status.storageKey) throw DomainError.notFound("Ce statut ne contient pas d'image.");
    const bytes = await this.storage.read(status.storageKey).catch(() => {
      throw DomainError.notFound("Image indisponible.");
    });
    const extension = status.storageKey.split(".").pop() ?? "";
    return { bytes, mimeType: MIME_BY_EXTENSION[extension] ?? "application/octet-stream" };
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const status = await this.loadVisible(actor, id);
    if (status.authorId !== actor.id) throw DomainError.forbidden("Vous ne pouvez supprimer que vos propres statuts.");
    await this.statuses.remove(id);
    if (status.storageKey) await this.storage.remove(status.storageKey).catch(() => {});
    await this.announce(actor.id);
  }

  /** Répondre à un statut : message privé à son auteur, avec un rappel du statut, comme sur WhatsApp. */
  async reply(actor: Actor, id: string, body: string): Promise<{ conversationId: string }> {
    const status = await this.loadVisible(actor, id);
    if (status.authorId === actor.id) throw DomainError.validation("Vous ne pouvez pas répondre à votre propre statut.");
    const conversationId = await this.messaging.openDirectBetween(actor.id, status.authorId);
    const about = status.text ? `« ${status.text.replace(/\s+/g, " ").slice(0, 80)} »` : "une image";
    await this.messaging.sendMessage(actor, { conversationId, body: `↩️ En réponse à votre statut : ${about}\n${body}` });
    return { conversationId };
  }

  async purgeExpired(): Promise<void> {
    const keys = await this.statuses.purgeExpired(this.clock.now());
    await Promise.all(keys.map((key) => this.storage.remove(key).catch(() => {})));
  }
}
