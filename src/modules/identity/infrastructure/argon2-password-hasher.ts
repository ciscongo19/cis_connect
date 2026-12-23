import { hash, verify } from "@node-rs/argon2";
import type { PasswordHasher } from "../domain/repositories";

/** Argon2id avec les paramètres recommandés par l'OWASP (19 Mio, 2 itérations). */
export class Argon2PasswordHasher implements PasswordHasher {
  hash(password: string): Promise<string> {
    return hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }
}
