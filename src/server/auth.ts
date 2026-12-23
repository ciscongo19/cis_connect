import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { can, type Actor, type Permission } from "@/shared/domain/access";
import { SESSION_COOKIE } from "@/shared/infrastructure/session-cookie";
import { container } from "@/container";

/** Acteur de la requête courante (dédupliqué par requête). */
export const getActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  // La validation de session compare l'expiration à l'heure courante : rendu à la requête uniquement.
  await connection();
  return container().auth.resolveActor(token);
});

export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/connexion");
  return actor;
}

/** Page réservée : redirige vers l'accueil si la permission manque (contrôle serveur). */
export async function requirePermission(...permissions: Permission[]): Promise<Actor> {
  const actor = await requireActor();
  if (!permissions.some((p) => can(actor, p))) redirect("/");
  return actor;
}

export async function requestIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}
