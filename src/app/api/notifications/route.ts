import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ req, actor }) =>
  container().notifications.list(actor, req.nextUrl.searchParams.get("unread") === "1"),
);
