import type { Server as HttpServer, IncomingMessage } from "node:http";
import { Server, type Socket } from "socket.io";
import type { Actor } from "@/shared/domain/access";
import { prisma } from "@/shared/infrastructure/prisma";
import { registerRealtimeHub } from "@/shared/infrastructure/realtime";
import { readCookie, SESSION_COOKIE } from "@/shared/infrastructure/session-cookie";
import { container } from "@/container";
import { createCallSignaling } from "./call-signaling";
import { attachMeetingRooms } from "./meeting-rooms";
import type { ClientToServerEvents, PresenceStatus, ServerToClientEvents } from "./events";

export interface SocketData {
  actor: Actor;
  token: string;
  conversations: Set<string>;
  idle: boolean;
}

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const SESSION_RECHECK_MS = 5 * 60_000;
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 30;

/** Même origine que la requête, ou origine explicitement autorisée (ALLOWED_ORIGINS). */
function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  const extra = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  try {
    return new URL(origin).host === req.headers.host || extra.includes(origin);
  } catch {
    return false;
  }
}

export function attachSocketServer(httpServer: HttpServer): AppServer {
  const io: AppServer = new Server(httpServer, {
    path: "/socket.io",
    serveClient: false,
    destroyUpgrade: false, // laisse Next.js gérer ses propres WebSockets (HMR)
    maxHttpBufferSize: 64 * 1024,
    allowRequest: (req, callback) => callback(null, isAllowedOrigin(req)),
  });

  const sockets = new Map<string, Set<AppSocket>>();
  const callSignaling = createCallSignaling(io);
  attachMeetingRooms(io);
  const modes = new Map<string, "AUTO" | "AWAY" | "DND">();

  const statusOf = (userId: string): PresenceStatus => {
    const set = sockets.get(userId);
    if (!set || set.size === 0) return "offline";
    const mode = modes.get(userId) ?? "AUTO";
    if (mode === "DND") return "dnd";
    if (mode === "AWAY" || [...set].every((s) => s.data.idle)) return "away";
    return "online";
  };

  const broadcastPresence = (userId: string) => io.emit("presence", { userId, status: statusOf(userId) });

  const loadMode = async (userId: string) => {
    const row = await prisma.user.findUnique({ where: { id: userId }, select: { presenceMode: true } });
    modes.set(userId, row?.presenceMode ?? "AUTO");
  };

  const revokeIfInvalid = async (socket: AppSocket) => {
    if (await container().auth.resolveActor(socket.data.token)) return;
    socket.emit("session:revoked");
    socket.disconnect(true);
  };

  /** Recharge les droits d'un utilisateur sur ses connexions ouvertes, puis l'en informe. */
  const refreshPermissions = async (userId: string) => {
    await Promise.all(
      [...(sockets.get(userId) ?? [])].map(async (socket) => {
        const actor = await container().auth.resolveActor(socket.data.token);
        if (actor) socket.data.actor = actor;
      }),
    );
    io.to(`user:${userId}`).emit("permissions:updated");
  };

  registerRealtimeHub({
    emitToUsers(userIds, event, payload) {
      if (event === "permissions:updated") {
        for (const id of userIds) void refreshPermissions(id).catch((error) => console.error("[permissions]", error));
        return;
      }
      if (event === "session:revoked") {
        // Ne déconnecte que les sockets dont la session n'est plus valide.
        for (const id of userIds) for (const socket of sockets.get(id) ?? []) void revokeIfInvalid(socket);
        return;
      }
      // Le nom d'évènement vient du port RealtimePublisher, typé côté application.
      const room = io.to(userIds.map((id) => `user:${id}`));
      (room.emit as (event: string, payload: unknown) => boolean).call(room, event, payload);
    },
    isOnline: (userId) => (sockets.get(userId)?.size ?? 0) > 0,
    onlineUserIds: () => [...sockets.keys()],
    disconnectUser: (userId) => {
      io.in(`user:${userId}`).disconnectSockets(true);
    },
  });

  // Authentification à la poignée de main : cookie de session HttpOnly envoyé automatiquement.
  io.use(async (socket, next) => {
    try {
      const token = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
      const actor = token ? await container().auth.resolveActor(token) : null;
      if (!actor || !token) return next(new Error("UNAUTHENTICATED"));
      socket.data = { actor, token, conversations: new Set(), idle: false };
      next();
    } catch {
      next(new Error("UNAUTHENTICATED"));
    }
  });

  io.on("connection", async (socket) => {
    const userId = socket.data.actor.id;
    const firstName = socket.data.actor.firstName;

    const set = sockets.get(userId) ?? new Set<AppSocket>();
    const wasOffline = set.size === 0;
    set.add(socket);
    sockets.set(userId, set);

    // Écouteurs branchés avant tout await : un évènement reçu juste après la connexion serait sinon perdu.
    const recheck = setInterval(() => void revokeIfInvalid(socket), SESSION_RECHECK_MS);
    callSignaling.attach(socket);

    /** Autorise un évènement sur une conversation uniquement pour un membre actif. */
    const ensureMember = async (conversationId: unknown): Promise<string | null> => {
      if (!isId(conversationId)) return null;
      if (socket.data.conversations.has(conversationId)) return conversationId;
      if (!(await container().messaging.isMember(userId, conversationId))) return null;
      socket.data.conversations.add(conversationId);
      return conversationId;
    };

    socket.on("presence:list", (ack) => {
      if (typeof ack !== "function") return;
      ack(Object.fromEntries([...sockets.keys()].map((id) => [id, statusOf(id)])));
    });

    socket.on("presence:idle", (idle) => {
      socket.data.idle = idle === true;
      broadcastPresence(userId);
    });

    socket.on("presence:refresh", async () => {
      await loadMode(userId);
      broadcastPresence(userId);
    });

    socket.on("typing", async (payload) => {
      const conversationId = await ensureMember(payload?.conversationId);
      if (!conversationId) return;
      const others = (await container().messaging.membersOf(conversationId)).filter((id) => id !== userId);
      if (others.length === 0) return;
      io.to(others.map((id) => `user:${id}`)).emit("typing", { conversationId, userId, name: firstName, typing: payload.typing === true });
    });

    socket.on("delivered", async (messageIds) => {
      if (!Array.isArray(messageIds)) return;
      await container().messaging.markDelivered(userId, messageIds.filter(isId)).catch(() => {});
    });

    socket.on("disconnect", async () => {
      clearInterval(recheck);
      const current = sockets.get(userId);
      current?.delete(socket);
      if (!current || current.size === 0) {
        sockets.delete(userId);
        await container().auth.touchLastSeen(userId).catch(() => {});
      }
      broadcastPresence(userId);
    });

    await socket.join(`user:${userId}`);
    if (wasOffline) await loadMode(userId);
    broadcastPresence(userId);
    // Présent à nouveau : les messages reçus pendant son absence passent à ✓✓ chez leurs auteurs.
    await container().messaging.markAllDelivered(userId).catch((error) => console.error("[accusés]", error));
  });

  return io;
}
