import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Relation avec chaque collègue (en relation, demande envoyée, demande reçue) pour l'annuaire. */
export const GET = authedRoute(({ actor }) => container().contacts.relations(actor));
