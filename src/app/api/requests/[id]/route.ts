import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ accept: z.boolean() });

/** Réponse du destinataire (ou d'un administrateur du groupe) : accepter ou refuser. */
export const POST = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Réponse invalide.");
  return container().contacts.respond(actor, params.id, parsed.data.accept, ip);
});

/** Annulation par l'expéditeur. */
export const DELETE = authedRoute<{ id: string }>(async ({ actor, params }) => {
  await container().contacts.cancel(actor, params.id);
});
