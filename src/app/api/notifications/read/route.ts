import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ ids: z.union([z.literal("all"), z.array(z.string().max(30)).max(200)]) });

export const POST = authedRoute(async ({ req, actor }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Requête invalide.");
  await container().notifications.markRead(actor, parsed.data.ids);
});
