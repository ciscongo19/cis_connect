import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Vérifie la chaîne HMAC du journal d'audit (détection d'altération). */
export const POST = authedRoute(({ actor }) => container().audit.verify(actor));
