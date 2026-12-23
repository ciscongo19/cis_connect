import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const PATCH = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  await container().userAdmin.update(actor, params.id, await readJson(req), ip);
});
