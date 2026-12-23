import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

type Params = { id: string };

export const PATCH = authedRoute<Params>(async ({ req, actor, params, ip }) =>
  container().departments.update(actor, params.id, await readJson(req), ip),
);

export const DELETE = authedRoute<Params>(async ({ actor, params, ip }) => {
  await container().departments.delete(actor, params.id, ip);
});
