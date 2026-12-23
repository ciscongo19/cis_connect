import { DomainError } from "@/shared/domain/errors";
import { meetingPresence } from "@/shared/infrastructure/meeting-presence";
import { MemoryRateLimiter } from "@/shared/infrastructure/rate-limiter";
import { publicRoute } from "@/server/http";
import { container } from "@/container";

// Lien connu sans compte : limite les essais de codes au hasard.
const limiter = new MemoryRateLimiter(60, 60_000);

/** Page d'entrée d'une réunion : accessible sans compte, à qui possède le lien. */
export const GET = publicRoute<{ code: string }>(async ({ params, ip }) => {
  if (!limiter.consume(`meeting-info:${ip ?? "unknown"}`)) throw DomainError.rateLimited();
  const { id, ...info } = await container().meetings.publicInfo(params.code);
  return { ...info, present: meetingPresence(id) };
});
