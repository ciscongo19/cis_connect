import { DomainError } from "@/shared/domain/errors";

export type ContactRequestKind = "DIRECT" | "GROUP_JOIN" | "GROUP_INVITE";
export type ContactRequestStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED";

export const MAX_REQUEST_MESSAGE = 500;
/** Garde-fou anti-sollicitation : demandes en attente simultanées par expéditeur. */
export const MAX_PENDING_SENT = 50;

export interface ContactRequestProps {
  id: string;
  kind: ContactRequestKind;
  status: ContactRequestStatus;
  fromUserId: string;
  toUserId: string | null;
  conversationId: string | null;
  message: string | null;
  respondedById: string | null;
  createdAt: Date;
  respondedAt: Date | null;
}

export function normalizeRequestMessage(raw: string | null | undefined): string | null {
  const message = (raw ?? "").trim().replace(/\s+/g, " ");
  if (message.length > MAX_REQUEST_MESSAGE) throw DomainError.validation(`Message trop long (${MAX_REQUEST_MESSAGE} caractères max).`);
  return message || null;
}

/**
 * Demande de mise en relation : discussion privée, adhésion à un groupe ou invitation.
 * Qui répond : le destinataire (DIRECT, GROUP_INVITE) ou un administrateur du groupe (GROUP_JOIN),
 * ce dernier contrôle étant fait par le service qui connaît le groupe.
 */
export class ContactRequest {
  private constructor(private props: ContactRequestProps) {}

  static restore(props: ContactRequestProps): ContactRequest {
    return new ContactRequest({ ...props });
  }

  get id() { return this.props.id; }
  get kind() { return this.props.kind; }
  get status() { return this.props.status; }
  get fromUserId() { return this.props.fromUserId; }
  get toUserId() { return this.props.toUserId; }
  get conversationId() { return this.props.conversationId; }
  get isPending() { return this.props.status === "PENDING"; }

  snapshot(): Readonly<ContactRequestProps> {
    return { ...this.props };
  }

  /** L'utilisateur qui reçoit la décision (celui qui doit rejoindre le groupe ou ouvrir la discussion). */
  get beneficiaryId(): string {
    return this.props.kind === "GROUP_INVITE" ? this.props.toUserId! : this.props.fromUserId;
  }

  private assertPending(): void {
    if (!this.isPending) throw DomainError.conflict("Cette demande a déjà reçu une réponse.");
  }

  /** `allowed` : le service a vérifié que l'acteur peut répondre (destinataire ou administrateur du groupe). */
  respond(actorId: string, accept: boolean, allowed: boolean, now: Date): void {
    this.assertPending();
    if (!allowed) throw DomainError.forbidden("Vous ne pouvez pas répondre à cette demande.");
    this.props.status = accept ? "ACCEPTED" : "DECLINED";
    this.props.respondedById = actorId;
    this.props.respondedAt = now;
  }

  cancel(actorId: string, now: Date): void {
    this.assertPending();
    if (actorId !== this.props.fromUserId) throw DomainError.forbidden("Seul l'expéditeur peut annuler sa demande.");
    this.props.status = "CANCELLED";
    this.props.respondedAt = now;
  }

  /** Clôture sans réponse explicite (ex. les deux parties sont déjà en relation). */
  settle(now: Date): void {
    if (!this.isPending) return;
    this.props.status = "ACCEPTED";
    this.props.respondedAt = now;
  }
}

export interface NewContactRequest {
  kind: ContactRequestKind;
  fromUserId: string;
  toUserId: string | null;
  conversationId: string | null;
  message: string | null;
}

export interface ContactRequestRepository {
  findById(id: string): Promise<ContactRequest | null>;
  findPending(criteria: { kind: ContactRequestKind; fromUserId?: string; toUserId?: string | null; conversationId?: string | null }): Promise<ContactRequest | null>;
  countPendingSent(userId: string): Promise<number>;
  create(data: NewContactRequest): Promise<ContactRequest>;
  save(request: ContactRequest): Promise<void>;
}
