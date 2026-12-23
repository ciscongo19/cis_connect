/**
 * Ports transverses utilisés par les services applicatifs.
 * Les implémentations vivent dans shared/infrastructure.
 */

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export interface AuditEntry {
  actorId: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  ip?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditLogger {
  record(entry: AuditEntry): Promise<void>;
}

/** Évènements diffusés en temps réel aux utilisateurs connectés. */
export type RealtimeEvent =
  | { type: "message:new"; payload: unknown }
  | { type: "message:updated"; payload: unknown }
  | { type: "receipt:updated"; payload: { conversationId: string; messageIds: string[]; userId: string; status: "DELIVERED" | "READ" } }
  | { type: "conversation:updated"; payload: { conversationId: string } }
  | { type: "notification:new"; payload: unknown }
  | { type: "announcement:new"; payload: unknown }
  | { type: "requests:updated"; payload: Record<string, never> }
  | { type: "statuses:updated"; payload: Record<string, never> }
  | { type: "permissions:updated"; payload: Record<string, never> }
  | { type: "session:revoked"; payload: { sessionId?: string } };

export interface RealtimePublisher {
  toUsers(userIds: string[], event: RealtimeEvent): void;
  isOnline(userId: string): boolean;
  onlineUserIds(): string[];
  disconnectUser(userId: string): void;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
  /** Livraison immédiate même en veille (messages) ; sinon priorité normale. */
  urgent?: boolean;
}

export interface PushSender {
  sendToUser(userId: string, payload: PushPayload): Promise<void>;
}

export interface RateLimiter {
  /** Retourne false si la limite est atteinte pour cette clé. */
  consume(key: string): boolean;
  reset(key: string): void;
}
