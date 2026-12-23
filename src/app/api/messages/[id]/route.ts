import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

type Params = { id: string };

export const PATCH = authedRoute<Params>(async ({ req, actor, params }) => {
  const parsed = z.object({ body: z.string().max(10_000) }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Message invalide.");
  return container().messaging.editMessage(actor, params.id, parsed.data.body);
});

export const DELETE = authedRoute<Params>(({ actor, params, ip }) => container().messaging.deleteMessage(actor, params.id, ip));
