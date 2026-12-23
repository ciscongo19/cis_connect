import { createHash, randomBytes } from "node:crypto";

/** Jeton opaque à transmettre au client ; seul son hash est conservé en base. */
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
