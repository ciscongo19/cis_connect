import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ actor }) => container().stats.dashboard(actor));
