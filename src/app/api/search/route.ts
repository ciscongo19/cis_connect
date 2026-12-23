import { authedRoute, optionalDate } from "@/server/http";
import { container } from "@/container";

/** Recherche globale : collaborateurs + messages des seules conversations de l'utilisateur. */
export const GET = authedRoute(async ({ req, actor }) => {
  const q = req.nextUrl.searchParams;
  const query = (q.get("q") ?? "").trim().slice(0, 100);
  if (query.length < 2) return { users: [], messages: [] };
  const c = container();
  const [users, messages] = await Promise.all([
    c.userAdmin.directory(actor, query),
    c.messaging.search(actor, { query, from: optionalDate(q.get("from")), to: optionalDate(q.get("to")) }),
  ]);
  return { users: users.slice(0, 20), messages };
});
