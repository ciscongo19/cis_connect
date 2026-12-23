import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { fullName, seesEveryone, type Actor } from "@/shared/domain/access";
import type { AuditLogger, Clock, RealtimePublisher } from "@/shared/application/ports";
import type { MessagingService } from "@/modules/messaging/application/messaging-service";
import type { UserDirectory } from "@/modules/messaging/domain/repositories";
import type { NotificationService } from "@/modules/notifications/application/notification-service";
import { MAX_PENDING_SENT, normalizeRequestMessage, type ContactRequest, type ContactRequestRepository } from "../domain/contact-request";
import type { ContactQueries } from "./dto";

const id = z.string().min(1).max(30);
const sendInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("DIRECT"), userId: id, message: z.string().nullish() }),
  z.object({ kind: z.literal("GROUP_JOIN"), conversationId: id, message: z.string().nullish() }),
  z.object({ kind: z.literal("GROUP_INVITE"), conversationId: id, userId: id, message: z.string().nullish() }),
]);

/** Résultat d'une demande : en attente, ou relation établie immédiatement (conversation ouverte). */
export type RequestOutcome = { status: "pending"; requestId: string } | { status: "connected"; conversationId: string };

const REQUESTS_LINK = "/demandes";

/**
 * Mise en relation : chacun voit tous les collaborateurs et tous les groupes, mais une discussion
 * privée hors groupe commun exige l'accord de l'autre, et l'entrée dans un groupe celui d'un administrateur
 * du groupe (demande d'adhésion) ou de l'intéressé (invitation). L'administrateur du système suit les mêmes règles.
 */
export class ContactService {
  constructor(
    private readonly requests: ContactRequestRepository,
    private readonly queries: ContactQueries,
    private readonly messaging: MessagingService,
    private readonly directory: UserDirectory,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimePublisher,
    private readonly audit: AuditLogger,
    private readonly clock: Clock,
  ) {}

  // ───────────── Lecture ─────────────

  list(actor: Actor) {
    return this.queries.requests(actor.id);
  }

  pendingCount(actor: Actor) {
    return this.queries.pendingIncomingCount(actor.id);
  }

  relations(actor: Actor) {
    return this.queries.relations(actor.id);
  }

  discoverGroups(actor: Actor, query?: string) {
    return this.queries.discoverGroups(actor.id, query);
  }

  // ───────────── Envoi ─────────────

  async send(actor: Actor, input: unknown): Promise<RequestOutcome> {
    const parsed = sendInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Demande invalide.");
    const data = parsed.data;
    const message = normalizeRequestMessage(data.message);
    if (data.kind === "DIRECT") return this.requestDirect(actor, data.userId, message);
    if (data.kind === "GROUP_JOIN") return this.requestJoin(actor, data.conversationId, message);
    return this.invite(actor, data.conversationId, data.userId, message);
  }

  private async requestDirect(actor: Actor, userId: string, message: string | null): Promise<RequestOutcome> {
    if (userId === actor.id) throw DomainError.validation("Vous ne pouvez pas vous envoyer une demande.");
    const [peer] = await this.directory.activeUsers([userId]);
    if (!peer) throw DomainError.notFound("Collaborateur introuvable ou désactivé.");

    // Déjà en relation (conversation commune) ou habilitation directory.all : la discussion s'ouvre directement.
    if (seesEveryone(actor) || (await this.queries.connected(actor.id, userId))) {
      return { status: "connected", conversationId: await this.messaging.openDirectBetween(actor.id, userId) };
    }
    // L'autre a déjà fait la démarche : les deux sont d'accord.
    const reverse = await this.requests.findPending({ kind: "DIRECT", fromUserId: userId, toUserId: actor.id });
    if (reverse) return this.accept(actor, reverse);

    const existing = await this.requests.findPending({ kind: "DIRECT", fromUserId: actor.id, toUserId: userId });
    if (existing) return { status: "pending", requestId: existing.id };

    const request = await this.create(actor, { kind: "DIRECT", toUserId: userId, conversationId: null, message });
    await this.notify([userId], "SYSTEM", `${fullName(actor)} souhaite discuter avec vous`, message);
    return { status: "pending", requestId: request.id };
  }

  private async requestJoin(actor: Actor, conversationId: string, message: string | null): Promise<RequestOutcome> {
    const group = await this.messaging.findGroup(conversationId);
    if (!group) throw DomainError.notFound("Groupe introuvable.");
    if (group.isMember(actor.id)) return { status: "connected", conversationId };

    const invitation = await this.requests.findPending({ kind: "GROUP_INVITE", toUserId: actor.id, conversationId });
    if (invitation) return this.accept(actor, invitation);

    const existing = await this.requests.findPending({ kind: "GROUP_JOIN", fromUserId: actor.id, conversationId });
    if (existing) return { status: "pending", requestId: existing.id };

    const request = await this.create(actor, { kind: "GROUP_JOIN", toUserId: null, conversationId, message });
    await this.notify(this.managersOf(group), "GROUP", `${fullName(actor)} demande à rejoindre « ${group.title ?? "le groupe"} »`, message);
    return { status: "pending", requestId: request.id };
  }

  private async invite(actor: Actor, conversationId: string, userId: string, message: string | null): Promise<RequestOutcome> {
    const group = await this.messaging.findGroup(conversationId);
    if (!group) throw DomainError.notFound("Groupe introuvable.");
    if (!group.canManage(actor)) throw DomainError.forbidden("Seuls les administrateurs du groupe peuvent inviter.");
    const [user] = await this.directory.activeUsers([userId]);
    if (!user) throw DomainError.notFound("Collaborateur introuvable ou désactivé.");
    if (group.isMember(userId)) throw DomainError.conflict(`${user.name} fait déjà partie du groupe.`);

    const joinRequest = await this.requests.findPending({ kind: "GROUP_JOIN", fromUserId: userId, conversationId });
    if (joinRequest) return this.accept(actor, joinRequest);

    const existing = await this.requests.findPending({ kind: "GROUP_INVITE", toUserId: userId, conversationId });
    if (existing) return { status: "pending", requestId: existing.id };

    const request = await this.create(actor, { kind: "GROUP_INVITE", toUserId: userId, conversationId, message });
    await this.notify([userId], "GROUP", `${fullName(actor)} vous invite dans « ${group.title ?? "un groupe"} »`, message);
    return { status: "pending", requestId: request.id };
  }

  /**
   * Ajout de membres par un administrateur du groupe : ajout direct des personnes déjà en relation avec lui
   * (demande acceptée ou conversation commune), invitation à accepter pour les autres.
   */
  async addOrInvite(actor: Actor, conversationId: string, userIds: string[], ip: string | null) {
    const group = await this.messaging.findGroup(conversationId);
    if (!group) throw DomainError.notFound("Groupe introuvable.");
    if (!group.canManage(actor)) throw DomainError.forbidden("Seuls les administrateurs du groupe peuvent ajouter des membres.");
    const candidates = [...new Set(userIds)].filter((id) => !group.isMember(id));
    const direct: string[] = [];
    const invite: string[] = [];
    for (const id of candidates) {
      if (await this.queries.connected(actor.id, id)) direct.push(id);
      else invite.push(id);
    }
    if (direct.length) await this.messaging.addMembers(actor, conversationId, direct, ip);
    for (const id of invite) await this.invite(actor, conversationId, id, null);
    return { added: direct.length, invited: invite.length };
  }

  /** Création d'un groupe : le créateur en est l'administrateur, les membres choisis suivent les règles d'ajout. */
  async createGroup(actor: Actor, input: unknown, ip: string | null) {
    const parsed = z.object({ memberIds: z.array(id).max(500).default([]) }).safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données du groupe invalides.");
    const conversationId = await this.messaging.createGroup(actor, input, ip);
    const memberIds = parsed.data.memberIds.filter((userId) => userId !== actor.id);
    const members = memberIds.length ? await this.addOrInvite(actor, conversationId, memberIds, ip) : { added: 0, invited: 0 };
    return { id: conversationId, ...members };
  }

  // ───────────── Réponse ─────────────

  async respond(actor: Actor, requestId: string, accept: boolean, ip: string | null): Promise<RequestOutcome | { status: "declined" }> {
    const request = await this.requests.findById(requestId);
    if (!request) throw DomainError.notFound("Demande introuvable.");
    if (accept) {
      const outcome = await this.accept(actor, request);
      if (request.kind === "GROUP_JOIN") {
        await this.audit.record({ actorId: actor.id, action: "group.join_accepted", targetType: "conversation", targetId: request.conversationId ?? undefined, ip, metadata: { userId: request.fromUserId } });
      }
      return outcome;
    }
    request.respond(actor.id, false, await this.mayRespond(actor, request), this.clock.now());
    await this.requests.save(request);
    if (request.kind === "GROUP_JOIN") {
      const group = await this.messaging.findGroup(request.conversationId!);
      await this.notify([request.fromUserId], "GROUP", `Votre demande pour « ${group?.title ?? "le groupe"} » n'a pas été acceptée`, null);
    }
    await this.broadcast(request);
    return { status: "declined" };
  }

  async cancel(actor: Actor, requestId: string) {
    const request = await this.requests.findById(requestId);
    if (!request) throw DomainError.notFound("Demande introuvable.");
    request.cancel(actor.id, this.clock.now());
    await this.requests.save(request);
    await this.broadcast(request);
  }

  private async accept(actor: Actor, request: ContactRequest): Promise<RequestOutcome> {
    request.respond(actor.id, true, await this.mayRespond(actor, request), this.clock.now());
    await this.requests.save(request);

    let conversationId: string;
    if (request.kind === "DIRECT") {
      conversationId = await this.messaging.openDirectBetween(request.fromUserId, request.toUserId!);
      await this.notify([request.fromUserId], "SYSTEM", `${fullName(actor)} a accepté votre demande de discussion`, null, `/messages/${conversationId}`);
    } else {
      conversationId = request.conversationId!;
      const group = await this.messaging.findGroup(conversationId);
      const title = group?.title ?? "le groupe";
      if (request.kind === "GROUP_JOIN") {
        await this.messaging.joinGroup(request.fromUserId, conversationId, `a rejoint le groupe (demande acceptée par ${fullName(actor)})`);
        await this.notify([request.fromUserId], "GROUP", `Bienvenue dans « ${title} » : votre demande a été acceptée`, null, `/messages/${conversationId}`);
      } else {
        await this.messaging.joinGroup(request.toUserId!, conversationId, "a rejoint le groupe sur invitation");
        await this.notify([request.fromUserId], "GROUP", `${fullName(actor)} a accepté votre invitation dans « ${title} »`, null, `/messages/${conversationId}`);
      }
    }
    await this.broadcast(request);
    return { status: "connected", conversationId };
  }

  /** Destinataire pour une demande privée ou une invitation ; administrateur du groupe (membre) pour une adhésion. */
  private async mayRespond(actor: Actor, request: ContactRequest): Promise<boolean> {
    if (request.kind !== "GROUP_JOIN") return request.toUserId === actor.id;
    const group = await this.messaging.findGroup(request.conversationId!);
    return !!group && group.canManage(actor) && request.fromUserId !== actor.id;
  }

  // ───────────── Outils ─────────────

  private async create(actor: Actor, data: { kind: ContactRequest["kind"]; toUserId: string | null; conversationId: string | null; message: string | null }) {
    if ((await this.requests.countPendingSent(actor.id)) >= MAX_PENDING_SENT) {
      throw DomainError.validation("Trop de demandes en attente : patientez qu'elles reçoivent une réponse ou annulez-en.");
    }
    const request = await this.requests.create({ ...data, fromUserId: actor.id });
    await this.broadcast(request);
    return request;
  }

  private managersOf(group: NonNullable<Awaited<ReturnType<MessagingService["findGroup"]>>>): string[] {
    return group.activeMembers().filter((m) => m.role !== "MEMBER").map((m) => m.userId);
  }

  private async notify(userIds: string[], type: "SYSTEM" | "GROUP", title: string, body: string | null, link = REQUESTS_LINK) {
    await this.notifications.notify(userIds, { type, title, body, link }).catch((error) => console.error("[demandes]", error));
  }

  /** Rafraîchit les listes et compteurs de toutes les personnes concernées. */
  private async broadcast(request: ContactRequest) {
    const ids = new Set([request.fromUserId]);
    if (request.toUserId) ids.add(request.toUserId);
    if (request.kind === "GROUP_JOIN") {
      const group = await this.messaging.findGroup(request.conversationId!);
      if (group) for (const m of this.managersOf(group)) ids.add(m);
    }
    this.realtime.toUsers([...ids], { type: "requests:updated", payload: {} });
  }
}
