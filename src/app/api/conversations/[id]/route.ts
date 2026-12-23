import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

type Params = { id: string };

export const GET = authedRoute<Params>(({ actor, params }) => container().messaging.getConversation(actor, params.id));

export const PATCH = authedRoute<Params>(async ({ req, actor, params }) => {
  await container().messaging.updateGroup(actor, params.id, await readJson(req));
});
