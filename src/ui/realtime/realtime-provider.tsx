"use client";

import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, PresenceStatus, ServerToClientEvents } from "@/realtime/events";
import { api } from "@/ui/lib/api";

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface Viewer {
  id: string;
  name: string;
  firstName: string;
  username: string;
  avatarColor: string;
  avatarUrl: string | null;
  roleLabels: string[];
  permissions: string[];
}

export interface Counters {
  messages: number;
  notifications: number;
  acknowledgements: number;
  /** Demandes reçues en attente de réponse (discussion, adhésion, invitation). */
  requests: number;
  /** Personnes dont au moins un statut n'a pas encore été vu. */
  statuses: number;
}

interface Toast {
  id: number;
  title: string;
  link: string | null;
}

interface RealtimeState {
  viewer: Viewer;
  socket: AppSocket | null;
  connected: boolean;
  presence: Record<string, PresenceStatus>;
  counters: Counters;
  refreshCounters: () => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
}

const RealtimeContext = createContext<RealtimeState | null>(null);

const IDLE_AFTER_MS = 5 * 60_000;

export function RealtimeProvider({ viewer, children }: { viewer: Viewer; children: ReactNode }) {
  const [socket, setSocket] = useState<AppSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [presence, setPresence] = useState<Record<string, PresenceStatus>>({});
  const [counters, setCounters] = useState<Counters>({ messages: 0, notifications: 0, acknowledgements: 0, requests: 0, statuses: 0 });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();

  const refreshCounters = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      api<Counters>("/api/me/counters").then(setCounters).catch(() => {});
    }, 250);
  }, []);

  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  useEffect(() => {
    const s: AppSocket = io({ path: "/socket.io", withCredentials: true, transports: ["websocket", "polling"] });
    // Connexion à un système externe : le socket ne peut être créé qu'après le montage (pas de `location` côté serveur).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSocket(s);

    s.on("connect", () => {
      setConnected(true);
      s.emit("presence:list", (statuses) => setPresence(statuses));
      refreshCounters();
    });
    s.on("disconnect", () => setConnected(false));
    s.on("connect_error", (error) => {
      if (error.message === "UNAUTHENTICATED") window.location.href = "/connexion";
    });
    s.on("presence", ({ userId, status }) => setPresence((p) => ({ ...p, [userId]: status })));
    // Droits modifiés par un administrateur : menus et boutons se mettent à jour sans recharger la page.
    s.on("permissions:updated", () => router.refresh());
    s.on("session:revoked", () => {
      window.location.href = "/connexion?expire=1";
    });
    s.on("message:new", (message) => {
      if (message.author.id !== viewer.id) {
        s.emit("delivered", [message.id]);
        refreshCounters();
      }
    });
    s.on("conversation:updated", refreshCounters);
    s.on("announcement:new", refreshCounters);
    s.on("requests:updated", refreshCounters);
    s.on("statuses:updated", refreshCounters);
    s.on("notification:new", (payload) => {
      refreshCounters();
      const id = Date.now() + Math.random();
      setToasts((list) => [...list.slice(-2), { id, title: payload.title, link: payload.link }]);
      setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 6000);
    });

    // Présence « absent » : onglet masqué ou inactivité prolongée.
    let idleTimer: ReturnType<typeof setTimeout>;
    let idle = false;
    const setIdle = (value: boolean) => {
      if (value === idle) return;
      idle = value;
      s.emit("presence:idle", value);
    };
    const onActivity = () => {
      setIdle(document.visibilityState === "hidden");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => setIdle(true), IDLE_AFTER_MS);
    };
    const events = ["pointerdown", "keydown", "visibilitychange", "focus"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    onActivity();

    return () => {
      clearTimeout(idleTimer);
      events.forEach((e) => window.removeEventListener(e, onActivity));
      s.disconnect();
    };
  }, [viewer.id, refreshCounters, router]);

  // Pastille de l'icône de l'application installée.
  useEffect(() => {
    const total = counters.messages + counters.notifications;
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (total > 0) nav.setAppBadge?.(total).catch(() => {});
    else nav.clearAppBadge?.().catch(() => {});
  }, [counters]);

  return (
    <RealtimeContext value={{ viewer, socket, connected, presence, counters, refreshCounters, toasts, dismissToast }}>
      {children}
    </RealtimeContext>
  );
}

export function useRealtime(): RealtimeState {
  const value = use(RealtimeContext);
  if (!value) throw new Error("useRealtime doit être utilisé dans RealtimeProvider");
  return value;
}

export function useViewer(): Viewer {
  return useRealtime().viewer;
}

/** Abonnement typé à un évènement Socket.IO pendant la durée de vie du composant. */
export function useSocketEvent<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]) {
  const { socket } = useRealtime();
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!socket) return;
    const listener = ((...args: Parameters<ServerToClientEvents[E]>) =>
      (ref.current as (...a: Parameters<ServerToClientEvents[E]>) => void)(...args)) as ServerToClientEvents[E];
    socket.on(event, listener as never);
    return () => {
      socket.off(event, listener as never);
    };
  }, [socket, event]);
}
