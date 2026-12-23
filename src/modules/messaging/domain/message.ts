import { DomainError } from "@/shared/domain/errors";

export type MessageKind = "TEXT" | "IMAGE" | "FILE" | "SYSTEM";
export type DeliveryStatus = "SENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED";

export const MAX_MESSAGE_LENGTH = 4000;
/** Délai pendant lequel l'auteur peut supprimer un message pour tout le monde (WhatsApp : ~2 jours). */
export const DELETE_FOR_EVERYONE_WINDOW_MS = 48 * 3_600_000;
/** Nombre maximal de discussions destinataires d'un transfert (limite anti-diffusion, comme WhatsApp). */
export const MAX_FORWARD_TARGETS = 5;
/** Média à vue unique jamais ouvert : effacé au bout de ce délai, comme sur WhatsApp. */
export const VIEW_ONCE_EXPIRY_DAYS = 14;
/** @tous : mentionne tous les membres du groupe. */
export const ALL_MEMBERS_MENTION = "tous";
export const ALLOWED_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "✅", "🎉"] as const;

export interface MessageProps {
  id: string;
  conversationId: string;
  authorId: string;
  kind: MessageKind;
  body: string;
  replyToId: string | null;
  forwarded: boolean;
  viewOnce: boolean;
  pinnedAt: Date | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
}

/** Normalise le texte d'un message ; vide autorisé uniquement avec une pièce jointe. */
export function normalizeMessageBody(raw: string | null | undefined, hasAttachments: boolean): string {
  const body = (raw ?? "").replace(/\r\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (!body && !hasAttachments) throw DomainError.validation("Le message est vide.");
  if (body.length > MAX_MESSAGE_LENGTH) {
    throw DomainError.validation(`Le message dépasse ${MAX_MESSAGE_LENGTH} caractères.`);
  }
  return body;
}

/** Usernames mentionnés sous la forme @prenom.nom. */
export function extractMentions(body: string): string[] {
  const found = body.match(/(?<![\w.])@([a-z0-9][a-z0-9.]{1,58}[a-z0-9])/gi) ?? [];
  return [...new Set(found.map((m) => m.slice(1).toLowerCase()))];
}

/** Jeton de mention d'un groupe : « Équipe Informatique » → @equipe.informatique. */
export function groupMentionToken(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 50)
    .replace(/\.+$/, "");
  return slug.length >= 3 ? slug : `groupe.${slug || "sans.nom"}`;
}

/** Vu unique : une seule photo ou un seul message vocal, sans légende (elle resterait lisible après l'ouverture). */
export function assertViewOnceContent(body: string, files: { isImage: boolean; mimeType: string }[]): void {
  if (body) throw DomainError.validation("Un média à vue unique ne peut pas avoir de légende.");
  const [file] = files;
  if (files.length !== 1 || !(file.isImage || file.mimeType.startsWith("audio/"))) {
    throw DomainError.validation("La vue unique s'applique à une seule photo ou un seul message vocal.");
  }
}

/**
 * Statut agrégé vu par l'auteur : lu si tous les destinataires ont lu,
 * distribué si tous l'ont reçu, sinon simplement envoyé (enregistré en base).
 */
export function aggregateStatus(receipts: { deliveredAt: Date | null; readAt: Date | null }[]): Exclude<DeliveryStatus, "SENDING" | "FAILED"> {
  if (receipts.length === 0) return "SENT";
  if (receipts.every((r) => r.readAt)) return "READ";
  if (receipts.every((r) => r.deliveredAt || r.readAt)) return "DELIVERED";
  return "SENT";
}

export class Message {
  private constructor(private props: MessageProps) {}

  static restore(props: MessageProps): Message {
    return new Message({ ...props });
  }

  get id() { return this.props.id; }
  get conversationId() { return this.props.conversationId; }
  get authorId() { return this.props.authorId; }
  get isDeleted() { return this.props.deletedAt !== null; }
  get createdAt() { return this.props.createdAt; }
  get viewOnce() { return this.props.viewOnce; }

  snapshot(): Readonly<MessageProps> {
    return { ...this.props };
  }

  edit(actorId: string, body: string, now: Date, editWindowMinutes: number): void {
    if (actorId !== this.props.authorId) throw DomainError.forbidden("Vous ne pouvez modifier que vos propres messages.");
    if (this.isDeleted) throw DomainError.conflict("Ce message a été supprimé.");
    if (this.props.kind === "SYSTEM" || this.props.viewOnce) throw DomainError.forbidden();
    const ageMinutes = (now.getTime() - this.props.createdAt.getTime()) / 60_000;
    if (ageMinutes > editWindowMinutes) {
      throw DomainError.forbidden(`Un message ne peut être modifié que dans les ${editWindowMinutes} minutes suivant son envoi.`);
    }
    const next = normalizeMessageBody(body, this.props.kind !== "TEXT");
    if (next === this.props.body) return;
    this.props.body = next;
    this.props.editedAt = now;
  }

  /**
   * « Supprimer pour tout le monde » : l'auteur, dans le délai autorisé (comme WhatsApp),
   * ou un administrateur du groupe à tout moment (modération). Suppression logique : la trace reste.
   */
  delete(actorId: string, now: Date, canModerate: boolean): void {
    const isAuthor = actorId === this.props.authorId;
    if (!isAuthor && !canModerate) {
      throw DomainError.forbidden("Vous ne pouvez supprimer pour tout le monde que vos propres messages. Utilisez « Supprimer pour moi ».");
    }
    if (isAuthor && !canModerate && now.getTime() - this.props.createdAt.getTime() > DELETE_FOR_EVERYONE_WINDOW_MS) {
      throw DomainError.forbidden("Ce message est trop ancien pour être supprimé pour tout le monde. Utilisez « Supprimer pour moi ».");
    }
    if (this.isDeleted) return;
    this.props.deletedAt = now;
    this.props.pinnedAt = null;
  }

  /** Transfert : ni les messages supprimés ni les messages système. */
  assertForwardable(): void {
    if (this.isDeleted) throw DomainError.conflict("Ce message a été supprimé.");
    if (this.props.kind === "SYSTEM" || this.props.viewOnce) throw DomainError.validation("Ce message ne peut pas être transféré.");
  }

  get body() { return this.props.body; }
  get kind() { return this.props.kind; }

  togglePin(now: Date): boolean {
    if (this.isDeleted) throw DomainError.conflict("Ce message a été supprimé.");
    this.props.pinnedAt = this.props.pinnedAt ? null : now;
    return this.props.pinnedAt !== null;
  }
}
