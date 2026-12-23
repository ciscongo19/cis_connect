import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const POST = authedRoute(async ({ req, actor }) => {
  await container().account.subscribePush(actor, await readJson(req), req.headers.get("user-agent"));
});

export const DELETE = authedRoute(async ({ req, actor }) => {
  const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Endpoint manquant.");
  await container().account.unsubscribePush(actor, parsed.data.endpoint);
});
