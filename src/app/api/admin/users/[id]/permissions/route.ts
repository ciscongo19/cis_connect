import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const PUT = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  await container().userAdmin.setPermissions(actor, params.id, await readJson(req), ip);
});
