import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const DELETE = authedRoute<{ id: string }>(async ({ actor, params, ip }) => {
  await container().userAdmin.revokeInvitation(actor, params.id, ip);
});
