import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ pinned: z.boolean().optional(), muted: z.boolean().optional(), archived: z.boolean().optional() });

export const PATCH = authedRoute<{ id: string }>(async ({ req, actor, params }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Préférences invalides.");
  await container().messaging.setPreferences(actor, params.id, parsed.data);
});
