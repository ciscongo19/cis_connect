import { createHmac } from "node:crypto";

const TURN_CREDENTIAL_TTL_SECONDS = 12 * 3600;

/**
 * Identifiants TURN temporaires (coturn `use-auth-secret`) : le secret reste sur le serveur.
 * Ces identifiants partent dans tous les navigateurs, invités compris ; ils expirent seuls,
 * ce qui empêche de se servir durablement du relais en dehors de l'application.
 */
export function turnCredentials(secret: string, nowMs: number, ttlSeconds = TURN_CREDENTIAL_TTL_SECONDS) {
  const username = String(Math.floor(nowMs / 1000) + ttlSeconds);
  return { username, credential: createHmac("sha1", secret).update(username).digest("base64") };
}
