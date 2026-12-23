import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const POST = authedRoute<{ id: string }>(({ actor, params }) => container().messaging.togglePin(actor, params.id));
