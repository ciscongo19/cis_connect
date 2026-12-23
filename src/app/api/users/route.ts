import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Annuaire : tous les comptes pour l'administration, sinon les membres des groupes de l'utilisateur. */
export const GET = authedRoute(({ req, actor }) => {
  const q = req.nextUrl.searchParams;
  return container().userAdmin.directory(actor, q.get("q") ?? undefined, q.get("department") ?? undefined);
});
