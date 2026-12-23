import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ onlyAdminsCanSend: z.boolean() });

/** Réglages d'un groupe réservés à ses administrateurs. */
export const PATCH = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Réglage invalide.");
  await container().messaging.setOnlyAdminsCanSend(actor, params.id, parsed.data.onlyAdminsCanSend, ip);
});
