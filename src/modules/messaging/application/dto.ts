import type { ConversationType, MemberRole } from "../domain/conversation";
import type { MessageKind } from "../domain/message";

/** Modèles de lecture sérialisables (API JSON, Socket.IO, composants client). */

export interface UserRef {
  id: string;
  name: string;
  username: string;
  avatarColor: string;
  avatarUrl: string | null;
}

export interface AttachmentDto {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  isImage: boolean;
}

export interface ReactionDto {
  emoji: string;
  count: number;
  mine: boolean;
  names: string[];
}

export interface MessageDto {
  id: string;
  conversationId: string;
  author: UserRef;
  kind: MessageKind;
  body: string;
  replyTo: { id: string; authorName: string; body: string; deleted: boolean } | null;
  attachments: AttachmentDto[];
  reactions: ReactionDto[];
  pinned: boolean;
  /** Message transféré depuis une autre discussion. */
  forwarded: boolean;
  /** Vu unique : le fichier n'est jamais listé dans `attachments`, il s'ouvre une fois via l'API dédiée. */
  viewOnce: { kind: "image" | "voice"; opened: boolean; openedBy: number; available: boolean } | null;
  /** Marqué important (⭐) par l'utilisateur qui consulte. */
  starred: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  /** Statut agrégé des accusés (pertinent pour l'auteur). */
  status: "SENT" | "DELIVERED" | "READ";
  deliveredBy: number;
  readBy: number;
  recipients: number;
}

export interface ConversationListItem {
  id: string;
  type: ConversationType;
  title: string;
  avatarColor: string;
  /** Photo du correspondant (conversation privée). */
  avatarUrl: string | null;
  peerId: string | null;
  memberCount: number;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  unread: number;
  lastMessageAt: string;
  lastMessage: { preview: string; authorName: string; mine: boolean; createdAt: string; status: "SENT" | "DELIVERED" | "READ" } | null;
}

export interface ConversationMemberDto extends UserRef {
  role: MemberRole;
  jobTitle: string | null;
}

export interface ConversationDetail {
  id: string;
  type: ConversationType;
  title: string;
  description: string | null;
  rules: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  peer: (UserRef & { jobTitle: string | null; departmentName: string | null; lastSeenAt: string | null }) | null;
  members: ConversationMemberDto[];
  myRole: MemberRole;
  /** Arrivé après la création du groupe : les messages antérieurs ne lui sont pas accessibles. */
  historyLimited: boolean;
  joinedAt: string;
  canManage: boolean;
  /** Groupe restreint : seuls ses administrateurs envoient des messages. */
  onlyAdminsCanSend: boolean;
  canSend: boolean;
  pinned: boolean;
  muted: boolean;
}

export interface MessagePage {
  messages: MessageDto[];
  hasMore: boolean;
  /** Première page uniquement : premier message non lu et nombre de non-lus (séparateur « N messages non lus »). */
  unread?: { firstId: string; count: number } | null;
}

export interface SearchFilter {
  query: string;
  from?: Date;
  to?: Date;
  conversationId?: string;
}

export interface MessageSearchHit {
  id: string;
  conversationId: string;
  conversationTitle: string;
  authorName: string;
  body: string;
  createdAt: string;
}

/** Port de lecture (CQRS léger) implémenté par l'infrastructure. */
export interface MessagingQueries {
  listConversations(userId: string): Promise<ConversationListItem[]>;
  conversationDetail(conversationId: string, userId: string): Promise<ConversationDetail | null>;
  messages(conversationId: string, userId: string, options: { before?: string; limit: number; pinnedOnly?: boolean }): Promise<MessagePage>;
  message(messageId: string, viewerId: string): Promise<MessageDto | null>;
  search(userId: string, filter: SearchFilter): Promise<MessageSearchHit[]>;
  unreadTotal(userId: string): Promise<number>;
  /** Messages marqués importants par l'utilisateur, toutes discussions confondues. */
  starred(userId: string): Promise<StarredMessage[]>;
  /** Détail des accusés d'un message (lu par / distribué à). */
  receipts(messageId: string): Promise<MessageInfo>;
  managedGroups(userId: string): Promise<{ id: string; title: string }[]>;
  /** Groupes de l'utilisateur et leurs membres (résolution des mentions de groupe). */
  groupsOf(userId: string): Promise<{ id: string; title: string; memberIds: string[] }[]>;
}

export interface StarredMessage extends MessageDto {
  conversationTitle: string;
}

export interface MessageInfo {
  read: { user: UserRef; at: string }[];
  delivered: { user: UserRef; at: string }[];
  pending: UserRef[];
}
