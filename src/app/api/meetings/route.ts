import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ actor }) => container().meetings.list(actor));

/** Réunion programmée, ou { instant: true } pour une réunion qui commence tout de suite. */
export const POST = authedRoute(async ({ req, actor, ip }) => {
  const body = await readJson(req);
  if ((body as { instant?: unknown } | null)?.instant === true) return container().meetings.startInstant(actor, ip);
  return container().meetings.schedule(actor, body, ip);
});
