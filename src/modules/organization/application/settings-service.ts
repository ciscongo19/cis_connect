import { assertCan, PERMISSIONS, type Actor } from "@/shared/domain/access";
import { DomainError } from "@/shared/domain/errors";
import type { AuditLogger } from "@/shared/application/ports";
import {
  DEFAULT_SETTINGS,
  platformSettingsSchema,
  type PlatformSettings,
  type SettingsRepository,
} from "../domain/platform-settings";

const CACHE_MS = 30_000;

/**
 * Cache unique par processus : Next.js peut charger ce module dans plusieurs bundles
 * (une instance par groupe de routes) ; une modification doit s'appliquer partout immédiatement.
 */
const shared = globalThis as unknown as { __cisSettingsCache?: { value: PlatformSettings; at: number } };

export class SettingsService {
  private get cache() {
    return shared.__cisSettingsCache;
  }
  private set cache(entry: { value: PlatformSettings; at: number } | undefined) {
    shared.__cisSettingsCache = entry;
  }

  constructor(
    private readonly repository: SettingsRepository,
    private readonly audit: AuditLogger,
  ) {}

  async get(): Promise<PlatformSettings> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.value;
    const stored = await this.repository.load();
    const parsed = platformSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...stored });
    const value = parsed.success ? parsed.data : DEFAULT_SETTINGS;
    this.cache = { value, at: Date.now() };
    return value;
  }

  async update(actor: Actor, input: unknown, ip?: string | null): Promise<PlatformSettings> {
    assertCan(actor, PERMISSIONS.SETTINGS_MANAGE);
    const parsed = platformSettingsSchema.safeParse(input);
    if (!parsed.success) {
      throw DomainError.validation("Paramètres invalides.", { issues: parsed.error.issues });
    }
    const before = await this.get();
    await this.repository.save(parsed.data);
    this.cache = undefined;
    const changed = Object.keys(parsed.data).filter(
      (key) => JSON.stringify(before[key as keyof PlatformSettings]) !== JSON.stringify(parsed.data[key as keyof PlatformSettings]),
    );
    await this.audit.record({ actorId: actor.id, action: "settings.updated", targetType: "settings", ip, metadata: { changed } });
    return parsed.data;
  }
}
