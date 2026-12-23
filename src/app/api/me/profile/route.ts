import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ actor }) => container().account.getProfile(actor));

export const PATCH = authedRoute(async ({ req, actor }) => {
  await container().account.updateProfile(actor, await readJson(req));
});
