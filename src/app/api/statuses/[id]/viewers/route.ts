import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute<{ id: string }>(({ actor, params }) => container().statuses.viewers(actor, params.id));
