/** Cookie de session : HttpOnly, SameSite=Lax, Secure + préfixe __Host- en production (HTTPS). */
export const IS_PRODUCTION = process.env.NODE_ENV === "production";

export const SESSION_COOKIE = IS_PRODUCTION ? "__Host-cis_session" : "cis_session";

export function sessionCookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: "lax" as const,
    path: "/",
    expires,
  };
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return undefined;
}
