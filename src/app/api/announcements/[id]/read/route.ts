import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const POST = authedRoute<{ id: string }>(async ({ actor, params }) => {
  await container().announcements.markRead(actor, params.id);
});
