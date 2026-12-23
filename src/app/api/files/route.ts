import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(async ({ req, actor }) => {
  const q = req.nextUrl.searchParams;
  const kind = q.get("kind");
  const files = await container().documents.library(actor, {
    query: q.get("q") ?? undefined,
    kind: kind === "image" || kind === "document" ? kind : undefined,
    conversationId: q.get("conversation") ?? undefined,
  });
  return files.map(({ storageKey: _key, ...file }) => file);
});
