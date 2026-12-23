import { DomainError } from "@/shared/domain/errors";
import type { Actor } from "@/shared/domain/access";

export type ConversationType = "DIRECT" | "GROUP";
export type MemberRole = "OWNER" | "ADMIN" | "MEMBER";

export interface Member {
  userId: string;
  role: MemberRole;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  joinedAt: Date;
  leftAt: Date | null;
}

export interface ConversationProps {
  id: string;
  type: ConversationType;
  directKey: string | null;
  title: string | null;
  description: string | null;
  rules: string | null;
  createdById: string;
  onlyAdminsCanSend: boolean;
  avatarKey: string | null;
  members: Member[];
}

export interface GroupDetails {
  title: string;
  description: string | null;
  rules: string | null;
}

export const MAX_GROUP_MEMBERS = 500;

export function normalizeGroupDetails(input: { title: string; description?: string | null; rules?: string | null }): GroupDetails {
  const title = input.title.trim().replace(/\s+/g, " ");
  if (title.length < 2 || title.length > 120) throw DomainError.validation("Le nom du groupe doit contenir entre 2 et 120 caractères.");
  const description = input.description?.trim() || null;
  if (description && description.length > 1000) throw DomainError.validation("Description trop longue (1000 caractères max).");
  const rules = input.rules?.trim() || null;
  if (rules && rules.length > 5000) throw DomainError.validation("Règles trop longues (5000 caractères max).");
  return { title, description, rules };
}

/**
 * Agrégat Conversation : garantit qu'un membre actif seul accède au fil,
 * et que la gestion d'un groupe reste réservée à ses administrateurs (OWNER : le créateur, ADMIN : nommé par un
 * administrateur). Comme sur WhatsApp, l'administrateur du système n'a aucun droit ici : il n'est qu'un membre comme un autre.
 */
export class Conversation {
  private constructor(private props: ConversationProps) {}

  static restore(props: ConversationProps): Conversation {
    return new Conversation({ ...props, members: props.members.map((m) => ({ ...m })) });
  }

  static directKey(a: string, b: string): string {
    return [a, b].sort().join(":");
  }

  get id() { return this.props.id; }
  get type() { return this.props.type; }
  get title() { return this.props.title; }
  get isGroup() { return this.props.type === "GROUP"; }

  snapshot(): Readonly<ConversationProps> {
    return { ...this.props, members: this.props.members.map((m) => ({ ...m })) };
  }

  activeMembers(): Member[] {
    return this.props.members.filter((m) => m.leftAt === null);
  }

  activeMemberIds(): string[] {
    return this.activeMembers().map((m) => m.userId);
  }

  member(userId: string): Member | undefined {
    return this.props.members.find((m) => m.userId === userId && m.leftAt === null);
  }

  isMember(userId: string): boolean {
    return this.member(userId) !== undefined;
  }

  /** Un membre ne voit que les messages envoyés depuis son arrivée dans la conversation. */
  canSeeMessage(userId: string, createdAt: Date): boolean {
    const member = this.member(userId);
    return member !== undefined && createdAt >= member.joinedAt;
  }

  /** Non-membre : on répond « introuvable » pour ne pas révéler l'existence du fil. */
  assertMember(userId: string): Member {
    const member = this.member(userId);
    if (!member) throw DomainError.notFound("Conversation introuvable.");
    return member;
  }

  canManage(actor: Actor): boolean {
    if (!this.isGroup) return false;
    const member = this.member(actor.id);
    return member !== undefined && member.role !== "MEMBER";
  }

  /** Groupe restreint : seuls ses administrateurs envoient des messages. */
  canSend(userId: string): boolean {
    const member = this.member(userId);
    return member !== undefined && (!this.props.onlyAdminsCanSend || member.role !== "MEMBER");
  }

  assertCanSend(userId: string): void {
    this.assertMember(userId);
    if (!this.canSend(userId)) throw DomainError.forbidden("Seuls les administrateurs de ce groupe peuvent envoyer des messages.");
  }

  /** Retourne false si le réglage avait déjà cette valeur. */
  setOnlyAdminsCanSend(actor: Actor, value: boolean): boolean {
    this.assertCanManage(actor);
    if (this.props.onlyAdminsCanSend === value) return false;
    this.props.onlyAdminsCanSend = value;
    return true;
  }

  assertCanManage(actor: Actor): void {
    if (!this.isGroup) throw DomainError.validation("Une conversation privée ne se gère pas comme un groupe.");
    if (!this.canManage(actor)) throw DomainError.forbidden("Seuls les administrateurs du groupe peuvent effectuer cette action.");
  }

  /** Nouvelle icône du groupe (null : retour à l'icône par défaut) ; renvoie la clé de l'ancienne image à effacer. */
  setAvatar(actor: Actor, avatarKey: string | null): string | null {
    this.assertCanManage(actor);
    const previous = this.props.avatarKey;
    this.props.avatarKey = avatarKey;
    return previous;
  }

  updateDetails(actor: Actor, details: GroupDetails): void {
    this.assertCanManage(actor);
    this.props.title = details.title;
    this.props.description = details.description;
    this.props.rules = details.rules;
  }

  addMembers(actor: Actor, userIds: string[], now: Date): string[] {
    this.assertCanManage(actor);
    const added: string[] = [];
    for (const userId of new Set(userIds)) {
      if (this.isMember(userId)) continue;
      const former = this.props.members.find((m) => m.userId === userId);
      if (former) {
        former.leftAt = null;
        former.role = "MEMBER";
        former.joinedAt = now;
      } else {
        this.props.members.push({ userId, role: "MEMBER", pinned: false, muted: false, archived: false, joinedAt: now, leftAt: null });
      }
      added.push(userId);
    }
    if (this.activeMembers().length > MAX_GROUP_MEMBERS) {
      throw DomainError.validation(`Un groupe ne peut pas dépasser ${MAX_GROUP_MEMBERS} membres.`);
    }
    return added;
  }

  /**
   * Entrée via une invitation : l'autorisation a été vérifiée à la création de l'invitation
   * (administrateur du groupe), aucun acteur n'est donc requis ici.
   */
  admitInvited(userId: string, now: Date): boolean {
    if (!this.isGroup || this.isMember(userId)) return false;
    const former = this.props.members.find((m) => m.userId === userId);
    if (former) Object.assign(former, { leftAt: null, role: "MEMBER", joinedAt: now });
    else this.props.members.push({ userId, role: "MEMBER", pinned: false, muted: false, archived: false, joinedAt: now, leftAt: null });
    return true;
  }

  /** Retrait par un administrateur du groupe, ou départ volontaire si actor === userId. */
  removeMember(actor: Actor, userId: string, now: Date): void {
    if (!this.isGroup) throw DomainError.validation("Impossible de quitter une conversation privée.");
    const target = this.assertMember(userId);
    if (actor.id !== userId) {
      this.assertCanManage(actor);
      if (target.role === "OWNER") throw DomainError.forbidden("Le créateur du groupe ne peut pas être retiré.");
    }
    target.leftAt = now;
    target.pinned = false;
    if (target.role === "OWNER") {
      target.role = "MEMBER";
      const successor = this.activeMembers().find((m) => m.role === "ADMIN") ?? this.activeMembers()[0];
      if (successor) successor.role = "OWNER";
    }
  }

  setMemberRole(actor: Actor, userId: string, role: Exclude<MemberRole, "OWNER">): void {
    this.assertCanManage(actor);
    const target = this.assertMember(userId);
    if (target.role === "OWNER") throw DomainError.forbidden("Le rôle du créateur du groupe ne peut pas être modifié.");
    target.role = role;
  }

  setPinned(userId: string, pinned: boolean): void {
    this.assertMember(userId).pinned = pinned;
  }

  setMuted(userId: string, muted: boolean): void {
    this.assertMember(userId).muted = muted;
  }

  /** Comme WhatsApp : une discussion archivée n'est plus épinglée. */
  setArchived(userId: string, archived: boolean): void {
    const member = this.assertMember(userId);
    member.archived = archived;
    if (archived) member.pinned = false;
  }

  /**
   * Nouveau message : la discussion ressort des archives pour les destinataires,
   * sauf s'ils l'ont mise en sourdine (elle reste alors rangée).
   */
  recipientsToUnarchive(senderId: string): string[] {
    return this.activeMembers()
      .filter((m) => m.userId !== senderId && m.archived && !m.muted)
      .map((m) => m.userId);
  }
}
