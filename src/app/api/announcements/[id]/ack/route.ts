import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const POST = authedRoute<{ id: string }>(async ({ actor, params, ip }) => {
  await container().announcements.acknowledge(actor, params.id, ip);
});
