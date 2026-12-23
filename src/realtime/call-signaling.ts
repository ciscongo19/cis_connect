import type { Server, Socket } from "socket.io";
import { can, fullName, PERMISSIONS } from "@/shared/domain/access";
import { avatarUrl } from "@/shared/domain/avatar";
import { prisma } from "@/shared/infrastructure/prisma";
import { container } from "@/container";
import type { CallEndReason, CallParty, CallPeer, CallSignal, CallStatus, ClientToServerEvents, IceServer, ServerToClientEvents } from "./events";
import type { SocketData } from "./socket-server";
import { turnCredentials } from "./turn-credentials";

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const RING_TIMEOUT_MS = 45_000;
const MAX_SDP_LENGTH = 32_000;
/** Maillage : chaque participant envoie son flux à tous les autres ; au-delà, la bande passante sature. */
export const MAX_CALL_PARTICIPANTS = 8;
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 40;

interface Call {
  id: string;
  conversationId: string;
  video: boolean;
  group: boolean;
  /** Nom du groupe ; null pour une conversation privée. */
  title: string | null;
  callerId: string;
  callerParty: CallParty;
  /** Membres actifs de la conversation (destinataires du statut « appel en cours »). */
  memberIds: string[];
  /** Participants connectés : socket → participant. */
  participants: Map<string, CallPeer & { userId: string }>;
  /** Utilisateurs qui sonnent encore (ni décroché, ni refusé, ni expiré). */
  ringing: Set<string>;
  /** Utilisateurs qui ont rejoint l'appel au moins une fois. */
  joinedUserIds: Set<string>;
  answeredAt: number | null;
  ringTimer: ReturnType<typeof setTimeout>;
}

/** STUN par défaut ; TURN optionnel (indispensable derrière certains pare-feu / NAT symétriques). */
export function iceServers(): IceServer[] {
  const stun = (process.env.STUN_URLS ?? "stun:stun.l.google.com:19302").split(",").map((u) => u.trim()).filter(Boolean);
  const servers: IceServer[] = stun.length ? [{ urls: stun }] : [];
  if (process.env.TURN_URL) {
    const urls = process.env.TURN_URL.split(",").map((u) => u.trim());
    // TURN_SECRET (production) : identifiants temporaires ; sinon identifiants fixes.
    const credentials = process.env.TURN_SECRET ? turnCredentials(process.env.TURN_SECRET, Date.now()) : { username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL };
    servers.push({ urls, ...credentials });
  }
  return servers;
}

export function isSignal(data: unknown): data is CallSignal {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  if (d.type === "offer" || d.type === "answer") return typeof d.sdp === "string" && d.sdp.length <= MAX_SDP_LENGTH;
  if (d.type === "candidate") {
    const c = d.candidate as Record<string, unknown> | null;
    return !!c && typeof c.candidate === "string" && c.candidate.length <= 2_000;
  }
  if (d.type === "screen") return typeof d.sharing === "boolean";
  return false;
}

/**
 * Appels audio/vidéo en conversation privée et en groupe (jusqu'à MAX_CALL_PARTICIPANTS).
 * Le serveur ne relaie que la signalisation (SDP, candidats ICE) entre paires de participants ;
 * les flux média passent directement entre navigateurs, chiffrés (DTLS-SRTP).
 * Celui qui rejoint envoie une offre à chaque participant déjà présent (pas de collision d'offres).
 * État en mémoire : adapté à une instance unique, comme le hub temps réel.
 */
export function createCallSignaling(io: AppServer) {
  const calls = new Map<string, Call>();
  const busy = new Map<string, string>(); // userId → callId (en appel ou en train de sonner)

  const toUsers = (userIds: Iterable<string>) => [...userIds].map((id) => `user:${id}`);

  const statusOf = (call: Call): CallStatus => ({
    conversationId: call.conversationId,
    callId: call.id,
    video: call.video,
    participants: call.participants.size,
  });

  const publishStatus = (call: Call, ended = false) =>
    io.to(toUsers(call.memberIds)).emit("call:status", { conversationId: call.conversationId, status: ended ? null : statusOf(call) });

  const release = (call: Call, userId: string) => {
    if (busy.get(userId) === call.id && !call.ringing.has(userId) && ![...call.participants.values()].some((p) => p.userId === userId)) {
      busy.delete(userId);
    }
  };

  const finish = (call: Call, reason: CallEndReason) => {
    if (!calls.delete(call.id)) return;
    clearTimeout(call.ringTimer);
    const involved = new Set([call.callerId, ...call.ringing, ...call.joinedUserIds]);
    for (const id of involved) if (busy.get(id) === call.id) busy.delete(id);
    io.to(toUsers(involved)).emit("call:ended", { callId: call.id, reason });
    publishStatus(call, true);

    const outcome = call.answeredAt ? "completed" : reason === "declined" ? "declined" : "missed";
    const durationSeconds = call.answeredAt ? Math.round((Date.now() - call.answeredAt) / 1000) : 0;
    const calleeIds = call.memberIds.filter((id) => id !== call.callerId && !call.joinedUserIds.has(id));
    void container()
      .messaging.logCall(call.callerId, call.conversationId, { video: call.video, outcome, durationSeconds, calleeIds })
      .catch((error) => console.error("[appels]", error));
  };

  /** Un appareil quitte l'appel ; l'appel se termine quand il ne reste plus personne avec qui parler. */
  const leave = (call: Call, socketId: string) => {
    const participant = call.participants.get(socketId);
    if (!participant) return;
    call.participants.delete(socketId);
    release(call, participant.userId);
    if (call.participants.size > 0) io.to([...call.participants.keys()]).emit("call:peer-left", { callId: call.id, peerId: socketId });

    if (call.participants.size === 0) return finish(call, "hangup");
    // Conversation privée, ou plus personne en attente de réponse : un participant seul raccroche.
    if (call.answeredAt && call.participants.size < 2 && (!call.group || call.ringing.size === 0)) return finish(call, "hangup");
    publishStatus(call);
  };

  const stopRinging = (call: Call, userIds: string[], reason: CallEndReason) => {
    for (const id of userIds) {
      if (!call.ringing.delete(id)) continue;
      release(call, id);
      io.to(`user:${id}`).emit("call:ended", { callId: call.id, reason });
    }
  };

  return {
    attach(socket: AppSocket) {
      const actor = socket.data.actor;
      const self: CallParty = { id: actor.id, name: fullName(actor), avatarColor: actor.avatarColor, avatarUrl: actor.avatarUrl };

      // Reconnexion (application rouverte depuis la notification) : l'appel qui sonne encore réapparaît.
      for (const call of calls.values()) {
        if (call.ringing.has(actor.id)) {
          socket.emit("call:incoming", { callId: call.id, conversationId: call.conversationId, video: call.video, from: call.callerParty, title: call.title });
        }
      }

      socket.on("call:invite", async (payload, ack) => {
        if (typeof ack !== "function") return;
        try {
          if (!isId(payload?.conversationId)) return ack({ ok: false, error: "Conversation invalide." });
          if (!can(socket.data.actor, PERMISSIONS.CALLS_START)) return ack({ ok: false, error: "Vous n'avez pas le droit d'appeler." });
          if (busy.has(actor.id)) return ack({ ok: false, error: "Un appel est déjà en cours." });
          const existing = [...calls.values()].find((c) => c.conversationId === payload.conversationId);
          if (existing) return ack({ ok: false, error: "Un appel est déjà en cours dans cette conversation : rejoignez-le." });

          const context = await container().messaging.callContext(actor.id, payload.conversationId);
          if (!context) return ack({ ok: false, error: "Appel impossible dans cette conversation." });
          if (!context.canStart) return ack({ ok: false, error: "Seuls les administrateurs de ce groupe peuvent lancer un appel." });
          const video = payload.video === true;

          // On ne fait pas sonner les membres déjà en communication.
          const ringing = context.peerIds.filter((id) => !busy.has(id));
          if (ringing.length === 0) {
            return ack({ ok: false, error: context.isGroup ? "Tous les membres du groupe sont déjà en communication." : "Votre correspondant est déjà en communication." });
          }

          const users = await prisma.user.findMany({
            where: { id: { in: ringing.slice(0, MAX_CALL_PARTICIPANTS) } },
            select: { id: true, firstName: true, lastName: true, avatarColor: true, avatarKey: true },
          });
          const invitees: CallParty[] = users.map((u) => ({ id: u.id, name: fullName(u), avatarColor: u.avatarColor, avatarUrl: avatarUrl(u.id, u.avatarKey) }));

          const callId = crypto.randomUUID();
          const call: Call = {
            id: callId,
            conversationId: payload.conversationId,
            video,
            group: context.isGroup,
            title: context.isGroup ? context.title : null,
            callerId: actor.id,
            callerParty: self,
            memberIds: [actor.id, ...context.peerIds],
            participants: new Map([[socket.id, { peerId: socket.id, party: self, userId: actor.id }]]),
            ringing: new Set(ringing),
            joinedUserIds: new Set([actor.id]),
            answeredAt: null,
            ringTimer: setTimeout(() => {
              if (!call.answeredAt) return finish(call, "missed");
              stopRinging(call, [...call.ringing], "missed");
              if (call.participants.size < 2) finish(call, "hangup");
            }, RING_TIMEOUT_MS),
          };
          calls.set(callId, call);
          for (const id of [actor.id, ...ringing]) busy.set(id, callId);

          io.to(toUsers(ringing)).emit("call:incoming", { callId, conversationId: call.conversationId, video, from: self, title: call.title });
          publishStatus(call);
          ack({ ok: true, callId, title: call.title ?? "", group: call.group, invitees, iceServers: iceServers() });

          // Push : fait sonner les téléphones dont l'application est en arrière-plan ou fermée.
          void container()
            .notifications.alertIncomingCall(ringing, { conversationId: call.conversationId, callerName: self.name, title: call.title, video })
            .catch((error) => console.error("[appels] push", error));
        } catch (error) {
          console.error("[appels]", error);
          ack({ ok: false, error: "Impossible de lancer l'appel." });
        }
      });

      /** Entrée dans un appel ou une réunion ; renvoie l'erreur à afficher, ou les participants déjà présents. */
      const enter = (call: Call): { error: string } | { peers: CallPeer[] } => {
        if ([...call.participants.values()].some((p) => p.userId === actor.id)) return { error: "Vous êtes déjà dans cet appel sur un autre appareil." };
        if (busy.has(actor.id) && busy.get(actor.id) !== call.id) return { error: "Vous êtes déjà dans un autre appel." };
        if (call.participants.size >= MAX_CALL_PARTICIPANTS) return { error: `Appel complet (${MAX_CALL_PARTICIPANTS} participants maximum).` };

        const peers = [...call.participants.values()].map(({ peerId, party }) => ({ peerId, party }));
        call.participants.set(socket.id, { peerId: socket.id, party: self, userId: actor.id });
        call.joinedUserIds.add(actor.id);
        call.ringing.delete(actor.id);
        busy.set(actor.id, call.id);
        call.answeredAt ??= Date.now();
        if (!call.group) clearTimeout(call.ringTimer);

        // Les autres appareils de cet utilisateur cessent de sonner.
        io.to(`user:${actor.id}`).except(socket.id).emit("call:ended", { callId: call.id, reason: "answered_elsewhere" });
        for (const peer of peers) io.to(peer.peerId).emit("call:peer-joined", { callId: call.id, peer: { peerId: socket.id, party: self } });
        publishStatus(call);
        return { peers };
      };

      socket.on("call:join", (payload, ack) => {
        if (typeof ack !== "function") return;
        const call = isId(payload?.callId) ? calls.get(payload.callId) : undefined;
        if (!call || !call.memberIds.includes(actor.id)) return ack({ ok: false, error: "Cet appel n'est plus disponible." });
        const entry = enter(call);
        if ("error" in entry) return ack({ ok: false, error: entry.error });
        ack({ ok: true, conversationId: call.conversationId, video: call.video, title: call.title ?? "", group: call.group, peers: entry.peers, iceServers: iceServers() });
      });

      socket.on("call:decline", (payload) => {
        const call = isId(payload?.callId) ? calls.get(payload.callId) : undefined;
        if (!call || !call.ringing.has(actor.id)) return;
        stopRinging(call, [actor.id], "declined");
        // Tout le monde a refusé avant qu'on décroche : l'appel s'arrête.
        if (!call.answeredAt && call.ringing.size === 0) finish(call, "declined");
        else if (call.answeredAt && call.participants.size < 2 && call.ringing.size === 0) finish(call, "hangup");
      });

      socket.on("call:leave", (payload) => {
        const call = isId(payload?.callId) ? calls.get(payload.callId) : undefined;
        if (call) leave(call, socket.id);
      });

      socket.on("call:signal", (payload) => {
        const call = isId(payload?.callId) ? calls.get(payload.callId) : undefined;
        if (!call || !call.participants.has(socket.id) || !isSignal(payload.data)) return;
        if (typeof payload.to !== "string" || !call.participants.has(payload.to)) return;
        io.to(payload.to).emit("call:signal", { callId: call.id, from: socket.id, data: payload.data });
      });

      socket.on("call:status", (payload, ack) => {
        if (typeof ack !== "function") return;
        const call = [...calls.values()].find((c) => c.conversationId === payload?.conversationId && c.memberIds.includes(actor.id));
        ack(call ? statusOf(call) : null);
      });

      socket.on("disconnect", () => {
        for (const call of [...calls.values()]) leave(call, socket.id);
      });
    },
  };
}
