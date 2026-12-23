import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { assertCan, fullName, PERMISSIONS, seesEveryone, type Actor } from "@/shared/domain/access";
import type { AuditLogger, Clock, RealtimePublisher } from "@/shared/application/ports";
import type { DocumentService } from "@/modules/documents/application/document-service";
import { MIME_BY_EXTENSION, validateFile, type FileStorage, type IncomingFile } from "@/modules/documents/domain/file-policy";
import type { SettingsService } from "@/modules/organization/application/settings-service";
import type { NotificationService } from "@/modules/notifications/application/notification-service";
import { Conversation, normalizeGroupDetails } from "../domain/conversation";
import {
  ALL_MEMBERS_MENTION,
  ALLOWED_REACTIONS,
  assertViewOnceContent,
  extractMentions,
  groupMentionToken,
  MAX_FORWARD_TARGETS,
  normalizeMessageBody,
  VIEW_ONCE_EXPIRY_DAYS,
} from "../domain/message";
import type { ConversationRepository, MessageRepository, UserDirectory } from "../domain/repositories";
import type { MessageDto, MessagingQueries, SearchFilter } from "./dto";

const groupInput = z.object({
  title: z.string(),
  description: z.string().nullish(),
  rules: z.string().nullish(),
});

export interface SendMessageCommand {
  conversationId: string;
  body?: string | null;
  replyToId?: string | null;
  files?: IncomingFile[];
  viewOnce?: boolean;
}

const GROUP_ICON_POLICY = { maxFileSizeMb: 2, allowedExtensions: ["png", "jpg", "jpeg", "webp"] };

function preview(dto: MessageDto): string {
  if (dto.viewOnce) return dto.viewOnce.kind === "image" ? "📷 Photo à vue unique" : "🎤 Message vocal à écoute unique";
  if (dto.body) return dto.body.replace(/\s+/g, " ");
  const [file] = dto.attachments;
  if (file) return file.isImage ? "📷 Image" : file.mimeType.startsWith("audio/") ? "🎤 Message vocal" : `📎 ${file.name}`;
  return "";
}

export class MessagingService {
  constructor(
    private readonly conversations: ConversationRepository,
    private readonly messages: MessageRepository,
    private readonly queries: MessagingQueries,
    private readonly directory: UserDirectory,
    private readonly documents: DocumentService,
    private readonly notifications: NotificationService,
    private readonly settings: SettingsService,
    private readonly realtime: RealtimePublisher,
    private readonly audit: AuditLogger,
    private readonly clock: Clock,
    private readonly groupIcons: FileStorage,
  ) {}

  // ───────────── Lecture ─────────────

  listConversations(actor: Actor) {
    return this.queries.listConversations(actor.id);
  }

  async getConversation(actor: Actor, conversationId: string) {
    const detail = await this.queries.conversationDetail(conversationId, actor.id);
    if (!detail) throw DomainError.notFound("Conversation introuvable.");
    return detail;
  }

  async listMessages(actor: Actor, conversationId: string, options: { before?: string; pinnedOnly?: boolean }) {
    await this.loadAsMember(actor, conversationId);
    return this.queries.messages(conversationId, actor.id, { ...options, limit: 40 });
  }

  search(actor: Actor, filter: SearchFilter) {
    if (filter.query.trim().length < 2) return Promise.resolve([]);
    return this.queries.search(actor.id, filter);
  }

  unreadTotal(actor: Actor) {
    return this.queries.unreadTotal(actor.id);
  }

  // ───────────── Conversations ─────────────

  async startDirect(actor: Actor, peerId: string): Promise<string> {
    if (peerId === actor.id) throw DomainError.validation("Impossible de démarrer une conversation avec vous-même.");
    const [peer] = await this.directory.activeUsers([peerId]);
    if (!peer) throw DomainError.notFound("Collaborateur introuvable ou désactivé.");
    const existing = await this.conversations.findByDirectKey(Conversation.directKey(actor.id, peerId));
    if (existing) return existing.id;
    // Nouvelle discussion : directe avec un membre d'un même groupe (habilitation directory.all : avec tout le monde),
    // sinon la personne doit d'abord accepter une demande de discussion.
    if (!(await this.canSee(actor, [peerId])).length) {
      throw DomainError.forbidden(`Envoyez d'abord une demande de discussion à ${peer.name}.`);
    }
    return this.openDirectBetween(actor.id, peerId);
  }

  /** Ouvre (ou retrouve) la discussion privée entre deux personnes ; l'autorisation est vérifiée par l'appelant. */
  async openDirectBetween(a: string, b: string): Promise<string> {
    const key = Conversation.directKey(a, b);
    const existing = await this.conversations.findByDirectKey(key);
    if (existing) return existing.id;
    const created = await this.conversations.create({
      type: "DIRECT",
      directKey: key,
      title: null,
      description: null,
      rules: null,
      createdById: a,
      members: [
        { userId: a, role: "MEMBER" },
        { userId: b, role: "MEMBER" },
      ],
    });
    this.realtime.toUsers([a, b], { type: "conversation:updated", payload: { conversationId: created.id } });
    return created.id;
  }

  /** Le créateur devient administrateur du groupe ; ContactService y ajoute ensuite les membres choisis. */
  async createGroup(actor: Actor, input: unknown, ip: string | null): Promise<string> {
    assertCan(actor, PERMISSIONS.GROUPS_CREATE, "Vous n'êtes pas autorisé à créer des groupes.");
    const parsed = groupInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données du groupe invalides.");
    const details = normalizeGroupDetails(parsed.data);
    const conversation = await this.conversations.create({
      type: "GROUP",
      directKey: null,
      ...details,
      createdById: actor.id,
      members: [{ userId: actor.id, role: "OWNER" }],
    });
    await this.systemMessage(conversation, actor, `${fullName(actor)} a créé le groupe « ${details.title} »`);
    await this.audit.record({ actorId: actor.id, action: "group.created", targetType: "conversation", targetId: conversation.id, ip, metadata: { title: details.title } });
    return conversation.id;
  }

  async updateGroup(actor: Actor, conversationId: string, input: unknown) {
    const conversation = await this.loadAsMember(actor, conversationId);
    const parsed = groupInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données du groupe invalides.");
    conversation.updateDetails(actor, normalizeGroupDetails(parsed.data));
    await this.conversations.save(conversation);
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "conversation:updated", payload: { conversationId } });
  }

  /** Icône du groupe : réservée à ses administrateurs. */
  async setGroupIcon(actor: Actor, conversationId: string, file: IncomingFile, ip: string | null) {
    const conversation = await this.loadAsMember(actor, conversationId);
    if (!conversation.canManage(actor)) throw DomainError.forbidden("Seuls les administrateurs du groupe peuvent changer son icône.");
    const image = validateFile(file, GROUP_ICON_POLICY);
    const { storageKey } = await this.groupIcons.save(image.bytes, image.extension);
    const previous = conversation.setAvatar(actor, storageKey);
    try {
      await this.conversations.save(conversation);
    } catch (error) {
      await this.groupIcons.remove(storageKey).catch(() => {});
      throw error;
    }
    if (previous) await this.groupIcons.remove(previous).catch(() => {});
    await this.afterIconChange(conversation, actor, `${fullName(actor)} a changé l'icône du groupe`, ip);
  }

  async removeGroupIcon(actor: Actor, conversationId: string, ip: string | null) {
    const conversation = await this.loadAsMember(actor, conversationId);
    if (!conversation.canManage(actor)) throw DomainError.forbidden("Seuls les administrateurs du groupe peuvent changer son icône.");
    const previous = conversation.setAvatar(actor, null);
    if (!previous) return;
    await this.conversations.save(conversation);
    await this.groupIcons.remove(previous).catch(() => {});
    await this.afterIconChange(conversation, actor, `${fullName(actor)} a retiré l'icône du groupe`, ip);
  }

  private async afterIconChange(conversation: Conversation, actor: Actor, text: string, ip: string | null) {
    await this.systemMessage(conversation, actor, text);
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "conversation:updated", payload: { conversationId: conversation.id } });
    await this.audit.record({ actorId: actor.id, action: "group.icon_changed", targetType: "conversation", targetId: conversation.id, ip });
  }

  /** Comme les photos de profil, l'icône est visible par tout utilisateur connecté (recherche de groupes). */
  async readGroupIcon(conversationId: string) {
    const key = (await this.conversations.findById(conversationId))?.snapshot().avatarKey;
    if (!key) throw DomainError.notFound("Aucune icône.");
    const bytes = await this.groupIcons.read(key).catch(() => {
      throw DomainError.notFound("Icône indisponible.");
    });
    return { bytes, mimeType: MIME_BY_EXTENSION[key.split(".").pop() ?? ""] ?? "application/octet-stream" };
  }

  /** Ajout direct : uniquement des personnes déjà en relation avec l'administrateur du groupe (voir ContactService). */
  async addMembers(actor: Actor, conversationId: string, userIds: string[], ip: string | null) {
    const conversation = await this.loadAsMember(actor, conversationId);
    const connected = await this.directory.connectedWith(actor.id, userIds);
    if (connected.length < new Set(userIds).size) throw DomainError.forbidden("Cette personne doit d'abord accepter votre invitation.");
    const users = await this.directory.activeUsers(connected);
    const added = conversation.addMembers(actor, users.map((u) => u.id), this.clock.now());
    if (added.length === 0) return;
    await this.conversations.save(conversation);
    const names = users.filter((u) => added.includes(u.id)).map((u) => u.name).join(", ");
    await this.systemMessage(conversation, actor, `${fullName(actor)} a ajouté ${names}`);
    await this.notifications.notify(added, { type: "GROUP", title: `Ajouté au groupe ${conversation.title ?? ""}`.trim(), body: `Par ${fullName(actor)}`, link: `/messages/${conversationId}` });
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "conversation:updated", payload: { conversationId } });
    await this.audit.record({ actorId: actor.id, action: "group.members_added", targetType: "conversation", targetId: conversationId, ip, metadata: { added } });
  }

  /** Nouveau compte créé via une invitation : rejoint les groupes ciblés par l'administrateur du groupe. */
  async admitInvited(userId: string, conversationIds: string[]) {
    for (const conversationId of conversationIds) await this.joinGroup(userId, conversationId, "a rejoint le groupe sur invitation");
  }

  /**
   * Entrée dans un groupe déjà autorisée (invitation acceptée, demande validée par un administrateur du groupe) :
   * message système, mise à jour temps réel. Retourne false si l'utilisateur était déjà membre.
   */
  async joinGroup(userId: string, conversationId: string, note: string): Promise<boolean> {
    const [user] = await this.directory.activeUsers([userId]);
    const conversation = await this.conversations.findById(conversationId);
    if (!user || !conversation?.admitInvited(userId, this.clock.now())) return false;
    await this.conversations.save(conversation);
    const message = await this.messages.create({
      conversationId,
      authorId: userId,
      kind: "SYSTEM",
      body: `${user.name} ${note}`,
      replyToId: null,
      recipientIds: [],
      files: [],
    });
    const dto = await this.queries.message(message.id, userId);
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "message:new", payload: dto });
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "conversation:updated", payload: { conversationId } });
    return true;
  }

  /** Groupe (agrégat) pour les décisions d'adhésion ; null si absent ou s'il s'agit d'une discussion privée. */
  async findGroup(conversationId: string): Promise<Conversation | null> {
    const conversation = await this.conversations.findById(conversationId);
    return conversation?.isGroup ? conversation : null;
  }

  /** Groupes que l'utilisateur administre : les seuls vers lesquels il peut envoyer un lien d'invitation. */
  managedGroups(actor: Actor) {
    return this.queries.managedGroups(actor.id);
  }

  async removeMember(actor: Actor, conversationId: string, userId: string, ip: string | null) {
    const conversation = await this.loadAsMember(actor, conversationId);
    const before = conversation.activeMemberIds();
    conversation.removeMember(actor, userId, this.clock.now());
    await this.conversations.save(conversation);
    const [user] = await this.directory.activeUsers([userId]);
    const text = userId === actor.id ? `${fullName(actor)} a quitté le groupe` : `${fullName(actor)} a retiré ${user?.name ?? "un membre"}`;
    await this.systemMessage(conversation, actor, text);
    this.realtime.toUsers(before, { type: "conversation:updated", payload: { conversationId } });
    await this.audit.record({ actorId: actor.id, action: userId === actor.id ? "group.left" : "group.member_removed", targetType: "conversation", targetId: conversationId, ip, metadata: { userId } });
  }

  async setMemberRole(actor: Actor, conversationId: string, userId: string, role: "ADMIN" | "MEMBER", ip: string | null) {
    const conversation = await this.loadAsMember(actor, conversationId);
    const previous = conversation.member(userId)?.role;
    conversation.setMemberRole(actor, userId, role);
    if (previous === role) return;
    await this.conversations.save(conversation);
    const [user] = await this.directory.activeUsers([userId]);
    const name = user?.name ?? "Un membre";
    await this.systemMessage(conversation, actor, role === "ADMIN" ? `${fullName(actor)} a nommé ${name} administrateur du groupe` : `${name} n'est plus administrateur du groupe`);
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "conversation:updated", payload: { conversationId } });
    await this.audit.record({ actorId: actor.id, action: "group.member_role_changed", targetType: "conversation", targetId: conversationId, ip, metadata: { userId, role } });
  }

  /** Comme les groupes WhatsApp : « Seuls les admins peuvent envoyer des messages ». */
  async setOnlyAdminsCanSend(actor: Actor, conversationId: string, value: boolean, ip: string | null) {
    const conversation = await this.loadAsMember(actor, conversationId);
    if (!conversation.setOnlyAdminsCanSend(actor, value)) return;
    await this.conversations.save(conversation);
    await this.systemMessage(
      conversation,
      actor,
      value ? `${fullName(actor)} a limité l'envoi de messages aux administrateurs du groupe` : `${fullName(actor)} a autorisé tous les membres à envoyer des messages`,
    );
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "conversation:updated", payload: { conversationId } });
    await this.audit.record({ actorId: actor.id, action: "group.send_permission_changed", targetType: "conversation", targetId: conversationId, ip, metadata: { onlyAdminsCanSend: value } });
  }

  async setPreferences(actor: Actor, conversationId: string, prefs: { pinned?: boolean; muted?: boolean; archived?: boolean }) {
    const conversation = await this.loadAsMember(actor, conversationId);
    if (prefs.archived !== undefined) conversation.setArchived(actor.id, prefs.archived);
    if (prefs.pinned !== undefined) conversation.setPinned(actor.id, prefs.pinned);
    if (prefs.muted !== undefined) conversation.setMuted(actor.id, prefs.muted);
    await this.conversations.save(conversation);
    this.realtime.toUsers([actor.id], { type: "conversation:updated", payload: { conversationId } });
  }

  // ───────────── Messages ─────────────

  /**
   * 1. identité et droits  2. appartenance  3. validation  4. enregistrement MySQL
   * 5. confirmation  6. diffusion temps réel  7. compteurs  8. notifications.
   */
  async sendMessage(actor: Actor, command: SendMessageCommand): Promise<MessageDto> {
    assertCan(actor, PERMISSIONS.MESSAGES_SEND);
    const conversation = await this.loadAsMember(actor, command.conversationId);
    conversation.assertCanSend(actor.id);
    const files = command.files ?? [];
    if (files.length > 0) assertCan(actor, PERMISSIONS.FILES_SEND, "Vous n'êtes pas autorisé à envoyer des fichiers.");
    const body = normalizeMessageBody(command.body, files.length > 0);

    if (command.replyToId) {
      const original = await this.messages.findById(command.replyToId);
      if (!original || original.conversationId !== conversation.id || !conversation.canSeeMessage(actor.id, original.createdAt)) {
        throw DomainError.validation("Message cité introuvable.");
      }
    }

    const stored = await this.documents.store(files);
    const recipients = conversation.activeMemberIds().filter((id) => id !== actor.id);
    let messageId: string;
    try {
      if (command.viewOnce) assertViewOnceContent(body, stored);
      const message = await this.messages.create({
        conversationId: conversation.id,
        authorId: actor.id,
        kind: stored.length === 0 ? "TEXT" : stored.every((f) => f.isImage) ? "IMAGE" : "FILE",
        body,
        replyToId: command.replyToId ?? null,
        recipientIds: recipients,
        files: stored,
        viewOnce: command.viewOnce === true,
      });
      messageId = message.id;
    } catch (error) {
      await this.documents.discard(stored);
      throw error;
    }

    return this.deliver(actor, conversation, messageId, recipients, body);
  }

  /** Diffusion d'un message enregistré : temps réel, sortie des archives, mentions et notifications push. */
  private async deliver(actor: Actor, conversation: Conversation, messageId: string, recipients: string[], body: string): Promise<MessageDto> {
    const dto = (await this.queries.message(messageId, actor.id))!;
    await this.messages.unarchive(conversation.id, conversation.recipientsToUnarchive(actor.id));
    await this.publish("message:new", conversation, dto, [actor.id, ...recipients]);

    const snapshot = conversation.snapshot();
    const muted = new Set(snapshot.members.filter((m) => m.muted).map((m) => m.userId));
    const tokens = extractMentions(body);
    const named = await this.directory.idsByUsernames(tokens);
    // @tous : les membres du groupe. @nom.du.groupe : un groupe dont l'auteur fait partie.
    const everyone = conversation.isGroup && tokens.includes(ALL_MEMBERS_MENTION) ? recipients : [];
    const groups = tokens.length > 0 ? (await this.queries.groupsOf(actor.id)).filter((g) => tokens.includes(groupMentionToken(g.title))) : [];
    const inGroups = groups.flatMap((g) => g.memberIds);
    const mentioned = [...new Set([...named, ...everyone, ...inGroups])].filter((id) => recipients.includes(id));
    const title = conversation.title ?? fullName(actor);
    await Promise.all([
      // Membres du groupe mentionné absents de cette discussion : ils sont prévenus sans voir le message.
      ...groups.map((g) =>
        this.notifications.notify(
          g.memberIds.filter((id) => id !== actor.id && !recipients.includes(id)),
          { type: "MENTION", title: `${fullName(actor)} a mentionné le groupe ${g.title}`, link: `/messages/${g.id}` },
        ),
      ),
      this.notifications.notify(
        mentioned,
        { type: "MENTION", title: `${fullName(actor)} vous a mentionné`, body: conversation.isGroup ? `Dans ${title}` : null, link: `/messages/${conversation.id}` },
        preview(dto),
      ),
      this.notifications.alertNewMessage(
        recipients.filter((id) => !muted.has(id) && !mentioned.includes(id)),
        { conversationId: conversation.id, conversationTitle: title, senderName: fullName(actor), preview: preview(dto), isGroup: conversation.isGroup },
      ),
    ]).catch((error) => console.error("[notifications]", error));

    return dto;
  }

  /**
   * Transfert (comme WhatsApp) : copie du texte et des pièces jointes vers 1 à 5 discussions
   * dont l'utilisateur est membre ; le message porte la mention « Transféré ».
   */
  async forwardMessage(actor: Actor, messageId: string, targetIds: string[]): Promise<number> {
    assertCan(actor, PERMISSIONS.MESSAGES_SEND);
    const { message } = await this.loadMessage(actor, messageId);
    message.assertForwardable();
    const targets = [...new Set(targetIds)];
    if (targets.length === 0) throw DomainError.validation("Choisissez au moins une discussion.");
    if (targets.length > MAX_FORWARD_TARGETS) throw DomainError.validation(`Transfert limité à ${MAX_FORWARD_TARGETS} discussions à la fois.`);
    const conversations = await Promise.all(targets.map((id) => this.loadAsMember(actor, id)));
    for (const conversation of conversations) conversation.assertCanSend(actor.id);

    const source = await this.queries.message(messageId, actor.id);
    const attachmentIds = source?.attachments.map((a) => a.id) ?? [];
    if (attachmentIds.length > 0) assertCan(actor, PERMISSIONS.FILES_SEND, "Vous n'êtes pas autorisé à envoyer des fichiers.");
    for (const conversation of conversations) {
      const files = await this.documents.duplicate(actor, attachmentIds);
      const recipients = conversation.activeMemberIds().filter((id) => id !== actor.id);
      let created: string;
      try {
        created = (
          await this.messages.create({
            conversationId: conversation.id,
            authorId: actor.id,
            kind: message.kind,
            body: message.body,
            replyToId: null,
            recipientIds: recipients,
            files,
            forwarded: true,
          })
        ).id;
      } catch (error) {
        await this.documents.discard(files);
        throw error;
      }
      await this.deliver(actor, conversation, created, recipients, message.body);
    }
    return conversations.length;
  }

  /** ⭐ Message important : marque personnelle, invisible pour les autres participants. */
  async toggleStar(actor: Actor, messageId: string, starred: boolean): Promise<MessageDto> {
    const { message } = await this.loadMessage(actor, messageId);
    if (message.isDeleted) throw DomainError.conflict("Ce message a été supprimé.");
    if (message.viewOnce) throw DomainError.validation("Un média à vue unique ne peut pas être marqué comme important.");
    await this.messages.setStarred(messageId, actor.id, starred, this.clock.now());
    const { conversation } = await this.loadMessage(actor, messageId);
    return this.withVisibleQuote(conversation, actor.id, (await this.queries.message(messageId, actor.id))!);
  }

  starredMessages(actor: Actor) {
    return this.queries.starred(actor.id);
  }

  /** « Supprimer pour moi » : le message disparaît uniquement de la vue de l'utilisateur. */
  async deleteForMe(actor: Actor, messageIds: string[]) {
    const ids = [...new Set(messageIds)].slice(0, 100);
    for (const id of ids) await this.loadMessage(actor, id);
    await this.messages.hideForUser(ids, actor.id, this.clock.now());
  }

  /** Infos du message (lu par / distribué à), réservées à son auteur comme sur WhatsApp. */
  async messageInfo(actor: Actor, messageId: string) {
    const { message } = await this.loadMessage(actor, messageId);
    if (message.authorId !== actor.id) throw DomainError.forbidden("Seul l'auteur peut consulter les infos de lecture.");
    return this.queries.receipts(messageId);
  }

  async editMessage(actor: Actor, messageId: string, body: string) {
    const { message, conversation } = await this.loadMessage(actor, messageId);
    conversation.assertCanSend(actor.id);
    const { messageEditWindowMinutes } = await this.settings.get();
    message.edit(actor.id, body, this.clock.now(), messageEditWindowMinutes);
    await this.messages.save(message);
    return this.broadcastUpdate(conversation, messageId, actor.id);
  }

  async deleteMessage(actor: Actor, messageId: string, ip: string | null) {
    const { message, conversation } = await this.loadMessage(actor, messageId);
    const moderator = conversation.canManage(actor);
    message.delete(actor.id, this.clock.now(), moderator);
    await this.messages.save(message);
    if (message.viewOnce) await this.documents.discardKeys(await this.messages.removeAttachments(messageId));
    if (message.authorId !== actor.id) {
      await this.audit.record({ actorId: actor.id, action: "message.moderated", targetType: "message", targetId: messageId, ip, metadata: { conversationId: conversation.id } });
    }
    return this.broadcastUpdate(conversation, messageId, actor.id);
  }

  async toggleReaction(actor: Actor, messageId: string, emoji: string) {
    if (!(ALLOWED_REACTIONS as readonly string[]).includes(emoji)) throw DomainError.validation("Réaction non disponible.");
    const { message, conversation } = await this.loadMessage(actor, messageId);
    if (message.isDeleted) throw DomainError.conflict("Ce message a été supprimé.");
    await this.messages.toggleReaction(messageId, actor.id, emoji);
    return this.broadcastUpdate(conversation, messageId, actor.id);
  }

  async togglePin(actor: Actor, messageId: string) {
    const { message, conversation } = await this.loadMessage(actor, messageId);
    if (conversation.isGroup && !conversation.canManage(actor) && message.authorId !== actor.id) {
      throw DomainError.forbidden("Seuls les administrateurs du groupe peuvent épingler les messages des autres.");
    }
    message.togglePin(this.clock.now());
    await this.messages.save(message);
    return this.broadcastUpdate(conversation, messageId, actor.id);
  }

  /**
   * Vu unique : renvoie le média une seule fois à chaque destinataire. L'auteur ne peut pas le rouvrir.
   * Le fichier est lu avant de consommer l'ouverture : une panne de lecture ne fait pas perdre le média.
   */
  async openViewOnce(actor: Actor, messageId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const { message, conversation } = await this.loadMessage(actor, messageId);
    if (!message.viewOnce || message.isDeleted) throw DomainError.notFound("Média introuvable.");
    if (message.authorId === actor.id) throw DomainError.forbidden("Un média à vue unique n'est visible que par ses destinataires.");
    const file = await this.messages.viewOnceFile(messageId);
    if (!file) throw DomainError.conflict("Ce média n'est plus disponible.");
    const bytes = await this.documents.readKey(file.storageKey);
    if (!(await this.messages.consumeViewOnce(messageId, actor.id, this.clock.now()))) {
      throw DomainError.conflict("Vous avez déjà ouvert ce média.");
    }
    if (await this.messages.viewOnceFullyOpened(messageId)) {
      await this.documents.discardKeys(await this.messages.removeAttachments(messageId));
    }
    await this.broadcastUpdate(conversation, messageId, actor.id);
    return { bytes, mimeType: file.mimeType };
  }

  /** Lecture : marque tous les messages reçus comme lus et informe les auteurs. */
  async markRead(actor: Actor, conversationId: string) {
    await this.loadAsMember(actor, conversationId);
    const changes = await this.messages.markConversationRead(actor.id, conversationId, this.clock.now());
    this.emitReceipts(changes, actor.id, "READ");
    this.realtime.toUsers([actor.id], { type: "conversation:updated", payload: { conversationId } });
  }

  /** Distribution : appelé par le client Socket.IO à la réception d'un message. */
  async markDelivered(userId: string, messageIds: string[]) {
    const ids = messageIds.slice(0, 200);
    if (ids.length === 0) return;
    const changes = await this.messages.markDelivered(userId, ids, this.clock.now());
    this.emitReceipts(changes, userId, "DELIVERED");
  }

  /** Connexion d'un appareil : les messages reçus pendant l'absence passent à ✓✓ chez leurs auteurs. */
  async markAllDelivered(userId: string) {
    this.emitReceipts(await this.messages.markAllDelivered(userId, this.clock.now()), userId, "DELIVERED");
  }

  /** Politique de conservation : purge des messages plus anciens que retentionDays (null = sans limite). */
  async applyRetention(): Promise<number> {
    const viewOnceCutoff = new Date(this.clock.now().getTime() - VIEW_ONCE_EXPIRY_DAYS * 86_400_000);
    await this.documents.discardKeys(await this.messages.purgeViewOnceBefore(viewOnceCutoff));
    const { retentionDays } = await this.settings.get();
    if (retentionDays === null) return 0;
    const cutoff = new Date(this.clock.now().getTime() - retentionDays * 86_400_000);
    const { messages, storageKeys } = await this.messages.purgeBefore(cutoff);
    await this.documents.discardKeys(storageKeys);
    if (messages > 0) {
      await this.audit.record({ actorId: null, action: "retention.purged", metadata: { messages, files: storageKeys.length, retentionDays } });
    }
    return messages;
  }

  // ───────────── Interne ─────────────

  /** Utilisateurs visibles par l'acteur : tous pour l'administration, sinon les membres de ses groupes. */
  private canSee(actor: Actor, ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    return seesEveryone(actor) ? Promise.resolve(unique) : this.directory.sharingGroupWith(actor.id, unique);
  }

  private emitReceipts(changes: { messageId: string; conversationId: string; authorId: string }[], userId: string, status: "DELIVERED" | "READ") {
    const byAuthor = new Map<string, { conversationId: string; ids: string[] }[]>();
    for (const change of changes) {
      const list = byAuthor.get(change.authorId) ?? [];
      const group = list.find((g) => g.conversationId === change.conversationId);
      if (group) group.ids.push(change.messageId);
      else list.push({ conversationId: change.conversationId, ids: [change.messageId] });
      byAuthor.set(change.authorId, list);
    }
    for (const [authorId, groups] of byAuthor) {
      for (const group of groups) {
        this.realtime.toUsers([authorId], { type: "receipt:updated", payload: { conversationId: group.conversationId, messageIds: group.ids, userId, status } });
      }
    }
  }

  /** Citation retirée si le message cité est antérieur à l'arrivée de ce membre. */
  private async withVisibleQuote(conversation: Conversation, userId: string, dto: MessageDto): Promise<MessageDto> {
    if (!dto.replyTo) return dto;
    const quoted = await this.messages.findById(dto.replyTo.id);
    return quoted && conversation.canSeeMessage(userId, quoted.createdAt) ? dto : { ...dto, replyTo: null };
  }

  /** Diffusion temps réel limitée aux membres autorisés à voir ce message (et sa citation). */
  private async publish(type: "message:new" | "message:updated", conversation: Conversation, dto: MessageDto, userIds: string[]) {
    const createdAt = new Date(dto.createdAt);
    const audience = userIds.filter((id) => conversation.canSeeMessage(id, createdAt));
    const quoted = dto.replyTo ? await this.messages.findById(dto.replyTo.id) : null;
    const seesQuote = (id: string) => !quoted || conversation.canSeeMessage(id, quoted.createdAt);
    this.realtime.toUsers(audience.filter(seesQuote), { type, payload: dto });
    this.realtime.toUsers(audience.filter((id) => !seesQuote(id)), { type, payload: { ...dto, replyTo: null } });
  }

  private async broadcastUpdate(conversation: Conversation, messageId: string, viewerId: string) {
    const dto = (await this.queries.message(messageId, viewerId))!;
    await this.publish("message:updated", conversation, dto, conversation.activeMemberIds());
    return this.withVisibleQuote(conversation, viewerId, dto);
  }

  private async systemMessage(conversation: Conversation, actor: Actor, text: string) {
    const message = await this.messages.create({
      conversationId: conversation.id,
      authorId: actor.id,
      kind: "SYSTEM",
      body: text,
      replyToId: null,
      recipientIds: [],
      files: [],
    });
    const dto = await this.queries.message(message.id, actor.id);
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "message:new", payload: dto });
  }

  /** Seul accès à une conversation : être membre, quel que soit le rôle dans le système. */
  private async loadAsMember(actor: Actor, conversationId: string): Promise<Conversation> {
    const conversation = await this.conversations.findById(conversationId);
    if (!conversation) throw DomainError.notFound("Conversation introuvable.");
    conversation.assertMember(actor.id);
    return conversation;
  }

  private async loadMessage(actor: Actor, messageId: string) {
    const message = await this.messages.findById(messageId);
    if (!message) throw DomainError.notFound("Message introuvable.");
    const conversation = await this.loadAsMember(actor, message.conversationId);
    // Message antérieur à l'arrivée du membre : il n'existe pas pour lui.
    if (!conversation.canSeeMessage(actor.id, message.createdAt)) throw DomainError.notFound("Message introuvable.");
    return { message, conversation };
  }

  // ───────────── Appels ─────────────

  /** Membres à faire sonner pour un appel (conversation privée ou groupe) ; null si l'appel n'est pas permis. */
  async callContext(userId: string, conversationId: string): Promise<{ peerIds: string[]; isGroup: boolean; title: string | null; canStart: boolean } | null> {
    const conversation = await this.conversations.findById(conversationId);
    if (!conversation || !conversation.isMember(userId)) return null;
    const peerIds = conversation.activeMemberIds().filter((id) => id !== userId);
    return peerIds.length > 0 ? { peerIds, isGroup: conversation.isGroup, title: conversation.title ?? null, canStart: conversation.canSend(userId) } : null;
  }

  /** Trace l'appel dans la conversation ; un appel manqué compte comme non lu et notifie l'appelé. */
  async logCall(
    callerId: string,
    conversationId: string,
    call: { video: boolean; outcome: "completed" | "missed" | "declined"; durationSeconds: number; calleeIds: string[] },
  ) {
    const conversation = await this.conversations.findById(conversationId);
    if (!conversation) return;
    const label = `${call.video ? "Appel vidéo" : "Appel vocal"}${conversation.isGroup ? " de groupe" : ""}`;
    const minutes = Math.floor(call.durationSeconds / 60);
    const duration = `${minutes > 0 ? `${minutes} min ` : ""}${call.durationSeconds % 60} s`;
    const body = { completed: `${label} · ${duration}`, missed: `${label} manqué`, declined: `${label} refusé` }[call.outcome];
    const missed = call.outcome === "missed";

    const message = await this.messages.create({
      conversationId,
      authorId: callerId,
      kind: "SYSTEM",
      body: `📞 ${body}`,
      replyToId: null,
      recipientIds: missed ? call.calleeIds : [],
      files: [],
    });
    const dto = await this.queries.message(message.id, callerId);
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "message:new", payload: dto });
    this.realtime.toUsers(conversation.activeMemberIds(), { type: "conversation:updated", payload: { conversationId } });
    if (missed) {
      const [caller] = await this.directory.activeUsers([callerId]);
      await this.notifications
        .notify(call.calleeIds, { type: "SYSTEM", title: `${label} manqué de ${caller?.name ?? "un collègue"}`, link: `/messages/${conversationId}` })
        .catch((error) => console.error("[notifications]", error));
    }
  }

  /** Utilisé par le serveur temps réel pour autoriser les évènements de saisie. */
  async isMember(userId: string, conversationId: string): Promise<boolean> {
    const conversation = await this.conversations.findById(conversationId);
    return conversation?.isMember(userId) ?? false;
  }

  async membersOf(conversationId: string): Promise<string[]> {
    const conversation = await this.conversations.findById(conversationId);
    return conversation?.activeMemberIds() ?? [];
  }
}
