import { assertCan, PERMISSIONS, type Actor } from "@/shared/domain/access";
import type { RealtimePublisher } from "@/shared/application/ports";

export interface PlatformStats {
  users: { active: number; disabled: number; pendingInvitations: number };
  conversations: { direct: number; groups: number };
  messages: { total: number; last7Days: number; perDay: { day: string; count: number }[] };
  storage: { files: number; bytes: number };
  security: { activeSessions: number; failedLogins24h: number; lockedAccounts: number };
  announcements: { active: number };
}

export interface StatsQueries {
  collect(now: Date): Promise<PlatformStats>;
}

export class StatsService {
  constructor(
    private readonly queries: StatsQueries,
    private readonly realtime: RealtimePublisher,
  ) {}

  async dashboard(actor: Actor) {
    assertCan(actor, PERMISSIONS.STATS_READ);
    const stats = await this.queries.collect(new Date());
    return { ...stats, online: this.realtime.onlineUserIds().length };
  }
}
