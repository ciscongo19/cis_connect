import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ userIds: z.array(z.string().max(30)).min(1).max(200) });

export const POST = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Sélectionnez au moins un collaborateur.");
  // Ajout direct des personnes déjà en relation, invitation (à accepter) pour les autres.
  return container().contacts.addOrInvite(actor, params.id, parsed.data.userIds, ip);
});
