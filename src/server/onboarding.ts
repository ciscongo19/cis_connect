import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { AccountCreated } from "@/modules/identity/application/user-admin-service";
import { SESSION_COOKIE, sessionCookieOptions } from "@/shared/infrastructure/session-cookie";
import { container } from "@/container";

/**
 * Après création d'un compte (inscription ou invitation) : entrée dans les groupes prévus
 * par l'administrateur, puis ouverture directe de la session si le compte est actif.
 */
export async function completeOnboarding(req: NextRequest, account: AccountCreated, password: string, ip: string | null) {
  const c = container();
  if (account.status === "PENDING") return NextResponse.json({ status: "PENDING" });

  await c.messaging.admitInvited(account.userId, account.conversationIds);
  const { token, expiresAt } = await c.auth.login({ email: account.email, password, ip, userAgent: req.headers.get("user-agent") });
  const response = NextResponse.json({
    status: "ACTIVE",
    redirectTo: account.conversationIds.length === 1 ? `/messages/${account.conversationIds[0]}` : "/",
  });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return response;
}
