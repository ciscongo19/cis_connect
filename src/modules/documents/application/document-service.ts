import { DomainError } from "@/shared/domain/errors";
import type { Actor } from "@/shared/domain/access";
import type { AuditLogger } from "@/shared/application/ports";
import type { SettingsService } from "@/modules/organization/application/settings-service";
import type { AttachmentRepository, LibraryFilter } from "../domain/attachment-repository";
import {
  MAX_FILES_PER_MESSAGE,
  validateFile,
  type FileStorage,
  type IncomingFile,
  type StoredFile,
} from "../domain/file-policy";

export class DocumentService {
  constructor(
    private readonly storage: FileStorage,
    private readonly attachments: AttachmentRepository,
    private readonly settings: SettingsService,
    private readonly audit: AuditLogger,
  ) {}

  /** Valide (extension, taille, signature, quota) puis stocke les fichiers en zone privée. */
  async store(files: IncomingFile[]): Promise<StoredFile[]> {
    if (files.length === 0) return [];
    if (files.length > MAX_FILES_PER_MESSAGE) {
      throw DomainError.validation(`${MAX_FILES_PER_MESSAGE} fichiers maximum par message.`);
    }
    const policy = await this.settings.get();
    const validated = files.map((file) => validateFile(file, policy));
    const incoming = validated.reduce((sum, f) => sum + f.size, 0);
    if ((await this.attachments.totalSize()) + incoming > policy.storageQuotaMb * 1024 * 1024) {
      throw DomainError.validation("Quota de stockage de l'entreprise atteint. Contactez l'administrateur.");
    }

    const stored: StoredFile[] = [];
    try {
      for (const file of validated) {
        const { storageKey, sha256 } = await this.storage.save(file.bytes, file.extension);
        stored.push({ storageKey, sha256, originalName: file.originalName, mimeType: file.mimeType, size: file.size, isImage: file.isImage });
      }
    } catch (error) {
      await this.discard(stored);
      throw error;
    }
    return stored;
  }

  /**
   * Copie des pièces jointes accessibles à l'utilisateur (transfert de message) :
   * chaque copie a son propre fichier, indépendant de la conservation de l'original.
   */
  async duplicate(actor: Actor, attachmentIds: string[]): Promise<StoredFile[]> {
    const copies: StoredFile[] = [];
    try {
      for (const id of attachmentIds) {
        const source = await this.attachments.findAccessible(id, actor.id);
        if (!source) throw DomainError.notFound("Pièce jointe introuvable.");
        const bytes = await this.storage.read(source.storageKey);
        const extension = source.storageKey.split(".").pop() ?? "bin";
        const { storageKey, sha256 } = await this.storage.save(bytes, extension);
        copies.push({
          storageKey,
          sha256,
          originalName: source.originalName,
          mimeType: source.mimeType,
          size: source.size,
          isImage: source.mimeType.startsWith("image/"),
        });
      }
    } catch (error) {
      await this.discard(copies);
      throw error;
    }
    return copies;
  }

  async discard(files: StoredFile[]): Promise<void> {
    await this.discardKeys(files.map((f) => f.storageKey));
  }

  async discardKeys(storageKeys: string[]): Promise<void> {
    await Promise.all(storageKeys.map((key) => this.storage.remove(key).catch(() => {})));
  }

  /** Lecture directe d'un fichier déjà autorisé par l'appelant (vu unique). */
  readKey(storageKey: string): Promise<Uint8Array> {
    return this.storage.read(storageKey).catch(() => {
      throw DomainError.notFound("Fichier indisponible sur le serveur.");
    });
  }

  library(actor: Actor, filter: LibraryFilter) {
    return this.attachments.listAccessible(actor.id, filter);
  }

  /** Les aperçus inline ne sont pas journalisés ; les téléchargements explicites le sont. */
  async open(actor: Actor, attachmentId: string, options: { download: boolean; ip: string | null }) {
    const attachment = await this.attachments.findAccessible(attachmentId, actor.id);
    if (!attachment) throw DomainError.notFound("Fichier introuvable.");
    const bytes = await this.storage.read(attachment.storageKey).catch(() => {
      throw DomainError.notFound("Fichier indisponible sur le serveur.");
    });
    if (options.download) {
      await this.audit.record({ actorId: actor.id, action: "file.downloaded", targetType: "attachment", targetId: attachmentId, ip: options.ip });
    }
    return { attachment, bytes };
  }
}
