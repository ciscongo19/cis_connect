import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

/** Applique une couleur à toute l'entreprise (permission settings.manage, vérifiée par le service). */
export const POST = authedRoute(async ({ req, actor, ip }) => container().account.applyAccentToAll(actor, await readJson(req), ip));
