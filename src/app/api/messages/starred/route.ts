import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Messages importants (⭐) de l'utilisateur, toutes discussions confondues. */
export const GET = authedRoute(({ actor }) => container().messaging.starredMessages(actor));
