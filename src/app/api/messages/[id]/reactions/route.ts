import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const POST = authedRoute<{ id: string }>(async ({ req, actor, params }) => {
  const parsed = z.object({ emoji: z.string().max(16) }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Réaction invalide.");
  return container().messaging.toggleReaction(actor, params.id, parsed.data.emoji);
});
