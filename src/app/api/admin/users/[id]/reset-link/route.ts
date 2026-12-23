import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const POST = authedRoute<{ id: string }>(({ actor, params, ip }) => container().userAdmin.createResetLink(actor, params.id, ip));
