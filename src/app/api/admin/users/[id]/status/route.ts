import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

/** Désactivation : révoque toutes les sessions et coupe les connexions temps réel. */
export const POST = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  const parsed = z.object({ status: z.enum(["ACTIVE", "DISABLED"]) }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Statut invalide.");
  await container().userAdmin.setStatus(actor, params.id, parsed.data.status, ip);
});
