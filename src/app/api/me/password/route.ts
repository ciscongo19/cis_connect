import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const POST = authedRoute(async ({ req, actor, ip }) => {
  await container().account.changePassword(actor, await readJson(req), ip);
});
