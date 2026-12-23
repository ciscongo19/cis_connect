import { prisma } from "@/shared/infrastructure/prisma";
import type { PlatformSettings, SettingsRepository } from "../domain/platform-settings";

const KEY = "platform";

export class PrismaSettingsRepository implements SettingsRepository {
  async load(): Promise<Partial<PlatformSettings>> {
    const row = await prisma.setting.findUnique({ where: { key: KEY } });
    return (row?.value as Partial<PlatformSettings> | undefined) ?? {};
  }

  async save(settings: PlatformSettings): Promise<void> {
    await prisma.setting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: settings },
      update: { value: settings },
    });
  }
}
