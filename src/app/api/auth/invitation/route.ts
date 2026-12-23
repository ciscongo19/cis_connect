import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { publicRoute, readJson } from "@/server/http";
import { completeOnboarding } from "@/server/onboarding";
import { container } from "@/container";

const schema = z.object({ token: z.string().min(10).max(200), password: z.string().max(200) }).passthrough();

/** Acceptation d'une invitation : création du compte, entrée dans le groupe ciblé, connexion. */
export const POST = publicRoute(async ({ req, ip }) => {
  const body = await readJson(req);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw DomainError.validation("Invitation invalide.");
  const account = await container().userAdmin.acceptInvitation(parsed.data.token, body, ip);
  return completeOnboarding(req, account, parsed.data.password, ip);
});
