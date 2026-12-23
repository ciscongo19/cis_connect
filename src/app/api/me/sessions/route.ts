import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(async ({ actor }) => {
  const sessions = await container().auth.listSessions(actor);
  return sessions.map((s) => ({ ...s, current: s.id === actor.sessionId }));
});
