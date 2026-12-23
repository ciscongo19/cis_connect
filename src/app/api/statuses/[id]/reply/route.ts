import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ body: z.string().trim().min(1).max(3500) });

export const POST = authedRoute<{ id: string }>(async ({ req, actor, params }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Écrivez votre réponse.");
  return container().statuses.reply(actor, params.id, parsed.data.body);
});
