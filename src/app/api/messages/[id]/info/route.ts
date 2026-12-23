import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Infos du message : lu par / distribué à (auteur uniquement). */
export const GET = authedRoute<{ id: string }>(({ actor, params }) => container().messaging.messageInfo(actor, params.id));
