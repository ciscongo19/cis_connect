import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const PATCH = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  const parsed = z.object({ archived: z.boolean() }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Requête invalide.");
  await container().announcements.setArchived(actor, params.id, parsed.data.archived, ip);
});
