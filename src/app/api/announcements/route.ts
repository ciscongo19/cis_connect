import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ req, actor }) => {
  const q = req.nextUrl.searchParams;
  return container().announcements.list(actor, { archived: q.get("archived") === "1", query: q.get("q") ?? undefined });
});

export const POST = authedRoute(async ({ req, actor, ip }) => container().announcements.publish(actor, await readJson(req), ip));
