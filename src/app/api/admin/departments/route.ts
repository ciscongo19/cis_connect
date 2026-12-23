import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(() => container().departments.list());

export const POST = authedRoute(async ({ req, actor, ip }) => container().departments.create(actor, await readJson(req), ip));
