import type { StoredFile } from "@/modules/documents/domain/file-policy";
import type { Conversation, ConversationType, MemberRole } from "./conversation";
import type { Message, MessageKind } from "./message";

export interface NewConversation {
  type: ConversationType;
  directKey: string | null;
  title: string | null;
  description: string | null;
  rules: string | null;
  createdById: string;
  members: { userId: string; role: MemberRole }[];
}

export interface ConversationRepository {
  findById(id: string): Promise<Conversation | null>;
  findByDirectKey(key: string): Promise<Conversation | null>;
  create(data: NewConversation): Promise<Conversation>;
  save(conversation: Conversation): Promise<void>;
  /** Liste des conversations actives d'un utilisateur (utilisé pour l'autorisation temps réel). */
  memberConversationIds(userId: string): Promise<string[]>;
}

export interface NewMessage {
  conversationId: string;
  authorId: string;
  kind: MessageKind;
  body: string;
  replyToId: string | null;
  recipientIds: string[];
  files: StoredFile[];
  forwarded?: boolean;
  viewOnce?: boolean;
}

export interface ReceiptChange {
  messageId: string;
  conversationId: string;
  authorId: string;
}

export interface MessageRepository {
  findById(id: string): Promise<Message | null>;
  /** Enregistre message, pièces jointes et accusés en une transaction, et met à jour la conversation. */
  create(data: NewMessage): Promise<Message>;
  save(message: Message): Promise<void>;
  toggleReaction(messageId: string, userId: string, emoji: string): Promise<boolean>;
  markDelivered(userId: string, messageIds: string[], at: Date): Promise<ReceiptChange[]>;
  markConversationRead(userId: string, conversationId: string, at: Date): Promise<ReceiptChange[]>;
  /** À la connexion : tout ce qui attendait cet utilisateur lui est désormais distribué. */
  markAllDelivered(userId: string, at: Date): Promise<ReceiptChange[]>;
  /** Fichier d'un média à vue unique ; null s'il a déjà été effacé. */
  viewOnceFile(messageId: string): Promise<{ storageKey: string; mimeType: string } | null>;
  /** Première ouverture par cet utilisateur : true ; déjà ouvert : false (sûr en cas de requêtes simultanées). */
  consumeViewOnce(messageId: string, userId: string, at: Date): Promise<boolean>;
  /** Tous les destinataires ont ouvert le média. */
  viewOnceFullyOpened(messageId: string): Promise<boolean>;
  /** Retire les pièces jointes du message ; renvoie les fichiers à effacer. */
  removeAttachments(messageId: string): Promise<string[]>;
  /** Retire les fichiers des médias à vue unique plus anciens que la date ; renvoie les fichiers à effacer. */
  purgeViewOnceBefore(cutoff: Date): Promise<string[]>;
  /** État personnel : ⭐ important / supprimé pour moi. */
  setStarred(messageId: string, userId: string, starred: boolean, at: Date): Promise<void>;
  hideForUser(messageIds: string[], userId: string, at: Date): Promise<void>;
  /** Sort la discussion des archives pour ces membres. */
  unarchive(conversationId: string, userIds: string[]): Promise<void>;
  /** Supprime définitivement les messages antérieurs à la date ; renvoie les fichiers à effacer. */
  purgeBefore(cutoff: Date): Promise<{ messages: number; storageKeys: string[] }>;
}

export interface UserDirectory {
  activeUsers(ids: string[]): Promise<{ id: string; name: string }[]>;
  idsByUsernames(usernames: string[]): Promise<string[]>;
  /** Parmi ces utilisateurs, ceux qui partagent au moins un groupe actif avec viewerId. */
  sharingGroupWith(viewerId: string, ids: string[]): Promise<string[]>;
  /** Parmi `ids`, les personnes avec qui `viewerId` a une conversation commune (demande acceptée ou groupe). */
  connectedWith(viewerId: string, ids: string[]): Promise<string[]>;
}
