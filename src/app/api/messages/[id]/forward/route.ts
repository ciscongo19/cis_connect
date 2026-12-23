import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ conversationIds: z.array(z.string().max(30)).min(1).max(5) });

/** Transférer un message vers 1 à 5 discussions. */
export const POST = authedRoute<{ id: string }>(async ({ req, actor, params }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Choisissez entre 1 et 5 discussions.");
  return { forwarded: await container().messaging.forwardMessage(actor, params.id, parsed.data.conversationIds) };
});
