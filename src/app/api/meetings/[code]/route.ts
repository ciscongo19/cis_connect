import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

type Params = { code: string };

export const GET = authedRoute<Params>(({ actor, params }) => container().meetings.get(actor, params.code));

export const PATCH = authedRoute<Params>(async ({ req, actor, params }) => container().meetings.reschedule(actor, params.code, await readJson(req)));

export const DELETE = authedRoute<Params>(async ({ actor, params, ip }) => {
  await container().meetings.cancel(actor, params.code, ip);
});
