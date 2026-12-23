import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

type Params = { id: string; userId: string };

export const PATCH = authedRoute<Params>(async ({ req, actor, params, ip }) => {
  const parsed = z.object({ role: z.enum(["ADMIN", "MEMBER"]) }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Rôle invalide.");
  await container().messaging.setMemberRole(actor, params.id, params.userId, parsed.data.role, ip);
});

/** Retrait d'un membre, ou départ volontaire si userId est l'utilisateur courant. */
export const DELETE = authedRoute<Params>(async ({ actor, params, ip }) => {
  await container().messaging.removeMember(actor, params.id, params.userId, ip);
});
