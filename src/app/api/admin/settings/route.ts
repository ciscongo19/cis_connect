import { assertCan, PERMISSIONS } from "@/shared/domain/access";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ actor }) => {
  assertCan(actor, PERMISSIONS.SETTINGS_MANAGE);
  return container().settings.get();
});

export const PUT = authedRoute(async ({ req, actor, ip }) => container().settings.update(actor, await readJson(req), ip));
