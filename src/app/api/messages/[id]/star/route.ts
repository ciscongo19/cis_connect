import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

/** ⭐ Marquer / retirer un message des messages importants. */
export const POST = authedRoute<{ id: string }>(async ({ req, actor, params }) => {
  const parsed = z.object({ starred: z.boolean() }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Requête invalide.");
  return container().messaging.toggleStar(actor, params.id, parsed.data.starred);
});
