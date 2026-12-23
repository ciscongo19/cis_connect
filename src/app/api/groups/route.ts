import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Tous les groupes, avec la situation de l'utilisateur (membre, demande envoyée, invité…). */
export const GET = authedRoute(({ req, actor }) => container().contacts.discoverGroups(actor, req.nextUrl.searchParams.get("q") ?? undefined));
