import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute(({ req, actor }) => {
  const q = req.nextUrl.searchParams;
  const status = q.get("status");
  return container().userAdmin.list(actor, {
    query: q.get("q") ?? undefined,
    status: status === "ACTIVE" || status === "DISABLED" ? status : undefined,
    departmentId: q.get("department") ?? undefined,
  });
});

/** Crée le compte et renvoie un lien d'activation à usage unique (72 h). */
export const POST = authedRoute(async ({ req, actor, ip }) => container().userAdmin.create(actor, await readJson(req), ip));
