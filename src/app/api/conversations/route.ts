import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ actor }) => container().messaging.listConversations(actor));

const directSchema = z.object({ type: z.literal("DIRECT"), userId: z.string().max(30) });

/** Ouvre une conversation privée (existante ou nouvelle) ou crée un groupe. */
export const POST = authedRoute(async ({ req, actor, ip }) => {
  const body = await readJson(req);
  const messaging = container().messaging;
  const direct = directSchema.safeParse(body);
  if (direct.success) return { id: await messaging.startDirect(actor, direct.data.userId) };
  if ((body as { type?: string })?.type === "GROUP") return container().contacts.createGroup(actor, body, ip);
  throw DomainError.validation("Type de conversation invalide.");
});
