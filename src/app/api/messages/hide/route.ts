import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

/** « Supprimer pour moi » : masque des messages pour l'utilisateur courant uniquement. */
export const POST = authedRoute(async ({ req, actor }) => {
  const parsed = z.object({ messageIds: z.array(z.string().max(30)).min(1).max(100) }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Requête invalide.");
  await container().messaging.deleteForMe(actor, parsed.data.messageIds);
});
