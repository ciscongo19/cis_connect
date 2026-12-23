import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ actor }) => container().userAdmin.listInvitations(actor));

export const POST = authedRoute(async ({ req, actor, ip }) => container().userAdmin.invite(actor, await readJson(req), ip));
