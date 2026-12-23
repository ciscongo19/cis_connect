import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const PATCH = authedRoute(async ({ req, actor }) => {
  await container().account.updatePreferences(actor, await readJson(req));
});
