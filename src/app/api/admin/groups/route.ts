import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Groupes administrés par l'utilisateur connecté : les seuls vers lesquels il peut envoyer un lien d'invitation. */
export const GET = authedRoute(({ actor }) => container().messaging.managedGroups(actor));
