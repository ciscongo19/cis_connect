import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { MemoryRateLimiter } from "@/shared/infrastructure/rate-limiter";
import { publicRoute, readJson } from "@/server/http";
import { completeOnboarding } from "@/server/onboarding";
import { container } from "@/container";

const schema = z.object({ password: z.string().max(200) }).passthrough();

// Anti-abus : 5 inscriptions par heure et par adresse IP.
const limiter = new MemoryRateLimiter(5, 3_600_000);

/** « Créer un compte » depuis la page de connexion (si l'administration l'autorise). */
export const POST = publicRoute(async ({ req, ip }) => {
  if (!limiter.consume(`register:${ip ?? "unknown"}`)) throw DomainError.rateLimited();
  const body = await readJson(req);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw DomainError.validation("Champs manquants.");
  const account = await container().userAdmin.register(body, ip);
  return completeOnboarding(req, account, parsed.data.password, ip);
});
