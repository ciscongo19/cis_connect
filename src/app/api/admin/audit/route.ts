import { authedRoute, optionalDate } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(async ({ req, actor }) => {
  const q = req.nextUrl.searchParams;
  const result = await container().audit.list(actor, {
    action: q.get("action") ?? undefined,
    actorQuery: q.get("actor") ?? undefined,
    from: optionalDate(q.get("from")),
    to: optionalDate(q.get("to")),
    page: Number(q.get("page") ?? 1) || 1,
  });
  return result;
});
