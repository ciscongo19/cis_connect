import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileStorage } from "../domain/file-policy";

/**
 * Stockage disque hors du dossier public : les fichiers ne sont servis
 * que par la route de téléchargement, après contrôle d'accès.
 */
export class LocalFileStorage implements FileStorage {
  private readonly root: string;

  constructor(directory: string) {
    this.root = path.resolve(process.cwd(), directory);
  }

  async save(bytes: Uint8Array, extension: string) {
    const now = new Date();
    const folder = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const storageKey = `${folder}/${randomBytes(16).toString("hex")}.${extension}`;
    await mkdir(path.join(this.root, folder), { recursive: true });
    await writeFile(this.resolve(storageKey), bytes, { flag: "wx" });
    return { storageKey, sha256: createHash("sha256").update(bytes).digest("hex") };
  }

  async read(storageKey: string) {
    return new Uint8Array(await readFile(this.resolve(storageKey)));
  }

  async remove(storageKey: string) {
    await rm(this.resolve(storageKey), { force: true });
  }

  /** Empêche toute sortie du répertoire racine (path traversal). */
  private resolve(storageKey: string): string {
    const full = path.resolve(this.root, storageKey);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Clé de stockage invalide");
    return full;
  }
}
