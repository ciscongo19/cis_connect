import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { publicRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ token: z.string().min(10).max(200), password: z.string().max(200) });

/** Activation de compte ou réinitialisation de mot de passe via lien à usage unique. */
export const POST = publicRoute(async ({ req, ip }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Lien ou mot de passe invalide.");
  await container().userAdmin.completeReset(parsed.data.token, parsed.data.password, ip);
});
