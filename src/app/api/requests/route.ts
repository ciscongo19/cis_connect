import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

/** Demandes reçues (à traiter) et envoyées (en attente). */
export const GET = authedRoute(({ actor }) => container().contacts.list(actor));

/** Nouvelle demande : discussion privée, adhésion à un groupe ou invitation dans un groupe. */
export const POST = authedRoute(async ({ req, actor }) => container().contacts.send(actor, await readJson(req)));
