import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/shared/infrastructure/session-cookie";

/**
 * Redirection optimiste vers la connexion si aucun cookie de session n'est présent.
 * La validité réelle de la session est vérifiée côté serveur (pages, API, Socket.IO).
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const url = new URL("/connexion", request.url);
  const { pathname, search } = request.nextUrl;
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|socket\\.io|icons|sw\\.js|manifest\\.webmanifest|icon\\.(?:png|svg)|favicon\\.ico|hors-ligne|connexion|inscription|activation|invitation|reunions/).*)",
  ],
};
