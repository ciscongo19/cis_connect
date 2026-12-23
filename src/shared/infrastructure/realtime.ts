import type { RealtimeEvent, RealtimePublisher } from "@/shared/application/ports";

/**
 * Le serveur Socket.IO (server.ts) enregistre ici son hub au démarrage.
 * Les Route Handlers Next.js, exécutés dans le même processus, publient
 * via ce registre. Pour plusieurs instances, remplacer le hub par une
 * implémentation adossée à Redis (adapter Socket.IO) sans toucher au métier.
 */
export interface RealtimeHub {
  emitToUsers(userIds: string[], event: string, payload: unknown): void;
  isOnline(userId: string): boolean;
  onlineUserIds(): string[];
  disconnectUser(userId: string): void;
}

const registry = globalThis as unknown as { __cisRealtimeHub?: RealtimeHub };

export function registerRealtimeHub(hub: RealtimeHub): void {
  registry.__cisRealtimeHub = hub;
}

export const socketRealtimePublisher: RealtimePublisher = {
  toUsers(userIds: string[], event: RealtimeEvent) {
    if (userIds.length === 0) return;
    registry.__cisRealtimeHub?.emitToUsers([...new Set(userIds)], event.type, event.payload);
  },
  isOnline(userId) {
    return registry.__cisRealtimeHub?.isOnline(userId) ?? false;
  },
  onlineUserIds() {
    return registry.__cisRealtimeHub?.onlineUserIds() ?? [];
  },
  disconnectUser(userId) {
    registry.__cisRealtimeHub?.disconnectUser(userId);
  },
};
