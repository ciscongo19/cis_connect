import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const DELETE = authedRoute<{ id: string }>(async ({ actor, params }) => {
  await container().statuses.remove(actor, params.id);
});
