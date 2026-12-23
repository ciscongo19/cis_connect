import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import type { Namespace, Server, Socket } from "socket.io";
import { can, fullName, PERMISSIONS } from "@/shared/domain/access";
import { DomainError, isDomainError } from "@/shared/domain/errors";
import { registerMeetingPresence } from "@/shared/infrastructure/meeting-presence";
import { MemoryRateLimiter } from "@/shared/infrastructure/rate-limiter";
import { readCookie, SESSION_COOKIE } from "@/shared/infrastructure/session-cookie";
import { pickAvatarColor } from "@/modules/identity/domain/value-objects";
import type { MeetingRecord } from "@/modules/meetings/application/meeting-service";
import { isMeetingCode, isMeetingReaction, normalizeGuestName, normalizeMeetingChat } from "@/modules/meetings/domain/meeting";
import { container } from "@/container";
import { iceServers, isSignal, MAX_CALL_PARTICIPANTS } from "./call-signaling";
import type { CallParty, MeetingClientEvents, MeetingEnterResult, MeetingJoined, MeetingLobbyGuest, MeetingParticipant, MeetingRoomSettings, MeetingServerEvents } from "./events";

const SESSION_RECHECK_MS = 5 * 60_000;
const MAX_LOBBY = 30;
const EXPELLED_MESSAGE = "L'organisateur vous a expulsé(e) de cette réunion.";

interface MeetingSocketData {
  meetingId: string;
  party: CallParty;
  guest: boolean;
  host: boolean;
  /** Compte connecté ; null pour un invité. */
  userId: string | null;
  sessionToken: string | null;
  /** Invité déjà admis qui revient après une coupure. */
  ticket: string | null;
  ip: string | null;
}

type MeetingNamespace = Namespace<MeetingClientEvents, MeetingServerEvents, Record<string, never>, MeetingSocketData>;
type MeetingSocket = Socket<MeetingClientEvents, MeetingServerEvents, Record<string, never>, MeetingSocketData>;

interface Room {
  id: string;
  hostId: string;
  settings: MeetingRoomSettings;
  participants: Map<string, MeetingParticipant>;
  lobby: Map<string, MeetingLobbyGuest & { mic: boolean; cam: boolean }>;
  /** Invités admis : ticket → identité conservée après une coupure réseau. */
  tickets: Map<string, CallParty>;
  handSequence: number;
}

const clientIp = (headers: IncomingHttpHeaders, fallback: string): string => {
  const forwarded = headers["x-forwarded-for"];
  return (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim() || fallback;
};

/**
 * Salles de réunion : canal Socket.IO séparé du canal principal. Une personne sans compte y accède
 * par le lien, mais ne voit que sa réunion (ni présence, ni conversations, ni annuaire).
 * Toute action d'organisateur est contrôlée ici : l'interface ne fait que la proposer.
 * Audio et vidéo circulent directement entre navigateurs ; le serveur relaie la signalisation et le chat.
 * État en mémoire (instance unique, comme le hub temps réel) : le chat n'est pas conservé.
 */
export function attachMeetingRooms(io: Server) {
  const nsp = io.of("/meetings") as unknown as MeetingNamespace;
  const rooms = new Map<string, Room>();
  /** Comptes expulsés, par réunion : la liste survit à la salle, fermée dès qu'elle est vide, jusqu'à la fin de la réunion. */
  const expelled = new Map<string, Set<string>>();
  const knockLimiter = new MemoryRateLimiter(20, 10 * 60_000);
  const chatLimiter = new MemoryRateLimiter(10, 10_000);
  const reactionLimiter = new MemoryRateLimiter(20, 10_000);

  registerMeetingPresence((meetingId) => rooms.get(meetingId)?.participants.size ?? 0);

  const roomKey = (room: Room) => `room:${room.id}`;
  const hostsKey = (room: Room) => `hosts:${room.id}`;
  const lobbyOf = (room: Room): MeetingLobbyGuest[] => [...room.lobby.values()].map(({ peerId, name }) => ({ peerId, name }));
  const publishLobby = (room: Room) => nsp.to(hostsKey(room)).emit("room:lobby", lobbyOf(room));

  const openRoom = (meeting: MeetingRecord): Room => {
    const existing = rooms.get(meeting.id);
    if (existing) return existing;
    const room: Room = {
      id: meeting.id,
      hostId: meeting.hostId,
      settings: { allowGuests: meeting.allowGuests, reactionsEnabled: meeting.reactionsEnabled, chatEnabled: meeting.chatEnabled },
      participants: new Map(),
      lobby: new Map(),
      tickets: new Map(),
      handSequence: 0,
    };
    rooms.set(meeting.id, room);
    return room;
  };

  const closeIfEmpty = (room: Room) => {
    if (room.participants.size === 0 && room.lobby.size === 0) rooms.delete(room.id);
  };

  /** Fait entrer une connexion dans la salle ; retourne ce qu'elle doit savoir pour établir les liaisons. */
  const enter = async (room: Room, socket: MeetingSocket, media: { mic: boolean; cam: boolean }): Promise<MeetingJoined | { error: string }> => {
    if (room.participants.size >= MAX_CALL_PARTICIPANTS) return { error: `Cette réunion est complète (${MAX_CALL_PARTICIPANTS} participants maximum).` };
    const { party, guest, host } = socket.data;
    const self: MeetingParticipant = { peerId: socket.id, party, guest, host, mic: media.mic, cam: media.cam, hand: null, presenting: false };
    const peers = [...room.participants.values()];
    room.participants.set(socket.id, self);
    await socket.join(roomKey(room));
    if (host) await socket.join(hostsKey(room));
    socket.to(roomKey(room)).emit("room:peer-joined", self);

    let ticket: string | null = null;
    if (guest) {
      ticket = socket.data.ticket ?? randomUUID();
      room.tickets.set(ticket, party);
    }
    return { self, peers, settings: room.settings, lobby: host ? lobbyOf(room) : [], iceServers: iceServers(), ticket };
  };

  const leave = (room: Room, socket: MeetingSocket) => {
    if (room.lobby.delete(socket.id)) publishLobby(room);
    if (room.participants.delete(socket.id)) nsp.to(roomKey(room)).emit("room:peer-left", { peerId: socket.id });
    closeIfEmpty(room);
  };

  const audit = (socket: MeetingSocket, action: string, metadata?: Record<string, unknown>) => {
    const { userId, meetingId, ip } = socket.data;
    if (!userId) return;
    void container().meetings.recordRoomAction(userId, action, meetingId, ip, metadata).catch((error) => console.error("[réunions]", error));
  };

  nsp.use(async (socket, next) => {
    try {
      const auth = socket.handshake.auth as { code?: unknown; name?: unknown; ticket?: unknown };
      if (!isMeetingCode(auth.code)) throw DomainError.notFound("Lien de réunion invalide.");
      const meeting = await container().meetings.roomContext(auth.code);
      const ip = clientIp(socket.handshake.headers, socket.handshake.address);
      const sessionToken = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
      const actor = sessionToken ? await container().auth.resolveActor(sessionToken) : null;

      if (actor) {
        if (!can(actor, PERMISSIONS.MEETINGS_JOIN)) throw DomainError.forbidden("Vous n'avez pas le droit de rejoindre une réunion.");
        if (expelled.get(meeting.id)?.has(actor.id)) throw DomainError.forbidden(EXPELLED_MESSAGE);
        socket.data = {
          meetingId: meeting.id,
          party: { id: actor.id, name: fullName(actor), avatarColor: actor.avatarColor, avatarUrl: actor.avatarUrl },
          guest: false,
          host: actor.id === meeting.hostId,
          userId: actor.id,
          sessionToken: sessionToken ?? null,
          ticket: null,
          ip,
        };
        return next();
      }

      // Personne sans compte : invité, si l'organisateur l'autorise.
      const ticket = typeof auth.ticket === "string" ? auth.ticket : null;
      const known = ticket ? rooms.get(meeting.id)?.tickets.get(ticket) : undefined;
      if (!known) {
        if (!(rooms.get(meeting.id)?.settings.allowGuests ?? meeting.allowGuests)) throw DomainError.forbidden("Cette réunion est réservée aux collaborateurs : connectez-vous pour entrer.");
        if (!knockLimiter.consume(`knock:${ip}`)) throw DomainError.rateLimited();
      }
      const name = known?.name ?? normalizeGuestName(auth.name);
      socket.data = {
        meetingId: meeting.id,
        party: known ?? { id: `guest:${randomUUID()}`, name, avatarColor: pickAvatarColor(name), avatarUrl: null },
        guest: true,
        host: false,
        userId: null,
        sessionToken: null,
        ticket: known ? ticket : null,
        ip,
      };
      next();
    } catch (error) {
      next(new Error(isDomainError(error) ? error.message : "Impossible de rejoindre la réunion."));
    }
  });

  nsp.on("connection", (socket) => {
    const { meetingId, guest, host } = socket.data;

    // Compte désactivé ou session révoquée pendant la réunion.
    const sessionToken = socket.data.sessionToken;
    const recheck = sessionToken
      ? setInterval(() => {
          void container()
            .auth.resolveActor(sessionToken)
            .then((actor) => {
              if (!actor) socket.disconnect(true);
            })
            .catch(() => {});
        }, SESSION_RECHECK_MS)
      : null;

    const currentRoom = () => rooms.get(meetingId);
    /** Salle, uniquement pour une connexion réellement entrée (pas la salle d'attente). */
    const joinedRoom = () => {
      const room = currentRoom();
      return room?.participants.has(socket.id) ? room : null;
    };
    const hostedRoom = () => (host ? joinedRoom() : null);

    socket.on("room:enter", async (payload, ack) => {
      if (typeof ack !== "function") return;
      const reply = (result: MeetingEnterResult) => ack(result);
      try {
        // Connexion ouverte avant l'expulsion (autre onglet) : le contrôle à la connexion ne l'a pas vue.
        if (socket.data.userId && expelled.get(meetingId)?.has(socket.data.userId)) return reply({ status: "error", error: EXPELLED_MESSAGE });
        const media = { mic: payload?.mic === true, cam: payload?.cam === true };
        const meeting = await container().meetings.roomContextById(meetingId);
        const room = openRoom(meeting);
        if (room.participants.has(socket.id) || room.lobby.has(socket.id)) return reply({ status: "error", error: "Déjà dans la réunion." });

        // Salle d'attente : tout invité sans ticket valide attend la décision de l'organisateur.
        if (guest && !socket.data.ticket) {
          if (room.lobby.size >= MAX_LOBBY) {
            closeIfEmpty(room);
            return reply({ status: "error", error: "Trop de personnes en salle d'attente. Réessayez dans un instant." });
          }
          room.lobby.set(socket.id, { peerId: socket.id, name: socket.data.party.name, ...media });
          publishLobby(room);
          return reply({ status: "waiting" });
        }

        const joined = await enter(room, socket, media);
        if ("error" in joined) {
          closeIfEmpty(room);
          return reply({ status: "error", error: joined.error });
        }
        reply({ status: "joined", ...joined });
      } catch (error) {
        reply({ status: "error", error: isDomainError(error) ? error.message : "Impossible de rejoindre la réunion." });
      }
    });

    socket.on("room:signal", (payload) => {
      const room = joinedRoom();
      if (!room || typeof payload?.to !== "string" || !room.participants.has(payload.to) || !isSignal(payload.data)) return;
      nsp.to(payload.to).emit("room:signal", { from: socket.id, data: payload.data });
    });

    socket.on("room:state", (payload) => {
      const room = joinedRoom();
      const self = room?.participants.get(socket.id);
      if (!room || !self || !payload) return;
      const change: Partial<Pick<MeetingParticipant, "mic" | "cam" | "presenting">> = {};
      if (typeof payload.mic === "boolean") change.mic = payload.mic;
      if (typeof payload.cam === "boolean") change.cam = payload.cam;
      if (typeof payload.presenting === "boolean") {
        // Une seule présentation à la fois.
        const other = [...room.participants.values()].some((p) => p.presenting && p.peerId !== socket.id);
        if (!payload.presenting || !other) change.presenting = payload.presenting;
      }
      Object.assign(self, change);
      nsp.to(roomKey(room)).emit("room:peer-updated", { peerId: socket.id, change });
    });

    socket.on("room:hand", (payload) => {
      const room = joinedRoom();
      const self = room?.participants.get(socket.id);
      if (!room || !self) return;
      self.hand = payload?.raised === true ? ++room.handSequence : null;
      nsp.to(roomKey(room)).emit("room:peer-updated", { peerId: socket.id, change: { hand: self.hand } });
    });

    socket.on("room:chat", (payload) => {
      const room = joinedRoom();
      const self = room?.participants.get(socket.id);
      if (!room || !self || (!room.settings.chatEnabled && !host)) return;
      const text = normalizeMeetingChat(payload?.text);
      if (!text || !chatLimiter.consume(socket.id)) return;
      nsp.to(roomKey(room)).emit("room:chat", { id: randomUUID(), peerId: socket.id, name: self.party.name, guest, text, at: new Date().toISOString() });
    });

    socket.on("room:reaction", (payload) => {
      const room = joinedRoom();
      const self = room?.participants.get(socket.id);
      if (!room || !self || (!room.settings.reactionsEnabled && !host)) return;
      if (!isMeetingReaction(payload?.emoji) || !reactionLimiter.consume(socket.id)) return;
      nsp.to(roomKey(room)).emit("room:reaction", { peerId: socket.id, name: self.party.name, emoji: payload.emoji });
    });

    // ───────────── Organisateur ─────────────

    socket.on("room:admit", async (payload) => {
      const room = hostedRoom();
      const pending = room && typeof payload?.peerId === "string" ? room.lobby.get(payload.peerId) : undefined;
      const target = pending ? nsp.sockets.get(pending.peerId) : undefined;
      if (!room || !pending) return;
      room.lobby.delete(pending.peerId);
      publishLobby(room);
      if (!target) return;
      if (payload.allow !== true) {
        target.emit("room:denied");
        target.disconnect(true);
        return audit(socket, "meeting.guest_denied", { name: pending.name });
      }
      const joined = await enter(room, target, { mic: pending.mic, cam: pending.cam });
      if ("error" in joined) {
        room.lobby.set(pending.peerId, pending);
        return publishLobby(room);
      }
      target.data.ticket = joined.ticket;
      target.emit("room:admitted", joined);
      audit(socket, "meeting.guest_admitted", { name: pending.name });
    });

    socket.on("room:mute", (payload) => {
      const room = hostedRoom();
      if (!room) return;
      const targets = payload?.peerId === null ? [...room.participants.values()].filter((p) => !p.host) : [room.participants.get(String(payload?.peerId))].filter((p): p is MeetingParticipant => !!p);
      for (const target of targets) {
        if (target.peerId === socket.id) continue;
        target.mic = false;
        nsp.to(target.peerId).emit("room:muted");
        nsp.to(roomKey(room)).emit("room:peer-updated", { peerId: target.peerId, change: { mic: false } });
      }
    });

    socket.on("room:lower-hand", (payload) => {
      const room = hostedRoom();
      const target = room?.participants.get(String(payload?.peerId));
      if (!room || !target) return;
      target.hand = null;
      nsp.to(roomKey(room)).emit("room:peer-updated", { peerId: target.peerId, change: { hand: null } });
    });

    socket.on("room:remove", (payload) => {
      const room = hostedRoom();
      const target = room?.participants.get(String(payload?.peerId));
      if (!room || !target || target.peerId === socket.id || target.host) return;
      if (!target.guest) expelled.set(room.id, (expelled.get(room.id) ?? new Set()).add(target.party.id));
      // La même personne peut être là depuis plusieurs onglets ou appareils : toutes ses connexions sortent.
      for (const connection of [...room.participants.values()].filter((p) => p.party.id === target.party.id)) {
        const targetSocket = nsp.sockets.get(connection.peerId);
        if (targetSocket?.data.ticket) room.tickets.delete(targetSocket.data.ticket);
        nsp.to(connection.peerId).emit("room:removed");
        targetSocket?.disconnect(true);
      }
      audit(socket, "meeting.participant_removed", { name: target.party.name, guest: target.guest });
    });

    socket.on("room:settings", async (payload) => {
      const room = hostedRoom();
      if (!room || !payload) return;
      const change: Partial<MeetingRoomSettings> = {};
      for (const key of ["allowGuests", "reactionsEnabled", "chatEnabled"] as const) {
        if (typeof payload[key] === "boolean") change[key] = payload[key];
      }
      if (Object.keys(change).length === 0) return;
      room.settings = { ...room.settings, ...change };
      nsp.to(roomKey(room)).emit("room:settings", room.settings);
      await container().meetings.updateRoomSettings(room.id, change).catch((error) => console.error("[réunions]", error));
      // Plus d'invités : ceux qui attendaient sont refusés.
      if (change.allowGuests === false) {
        for (const pending of [...room.lobby.values()]) {
          const target = nsp.sockets.get(pending.peerId);
          target?.emit("room:denied");
          target?.disconnect(true);
        }
      }
    });

    socket.on("room:end", async () => {
      const room = hostedRoom();
      if (!room || !socket.data.userId) return;
      await container().meetings.endRoom(room.id, socket.data.userId, socket.data.ip).catch((error) => console.error("[réunions]", error));
      const everyone = [...room.participants.keys(), ...room.lobby.keys()];
      rooms.delete(room.id);
      expelled.delete(room.id);
      if (everyone.length > 0) nsp.to(everyone).emit("room:ended");
      // Laisse le message arriver avant de couper.
      setTimeout(() => nsp.in(everyone).disconnectSockets(true), 1000).unref();
    });

    socket.on("disconnect", () => {
      if (recheck) clearInterval(recheck);
      chatLimiter.reset(socket.id);
      reactionLimiter.reset(socket.id);
      const room = currentRoom();
      if (room) leave(room, socket);
    });
  });

  return nsp;
}
