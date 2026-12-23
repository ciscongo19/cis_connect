import { DomainError } from "@/shared/domain/errors";

/** Type MIME servi pour chaque extension : on ne fait jamais confiance au type annoncé par le client. */
export const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  zip: "application/zip",
  webm: "audio/webm",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
};

type Signature = (b: Uint8Array) => boolean;

const startsWith = (...bytes: number[]): Signature => (b) => bytes.every((v, i) => b[i] === v);
const OLE = startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const ZIP = startsWith(0x50, 0x4b, 0x03, 0x04);
const ISO_MEDIA: Signature = (b) => b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70; // « ftyp »
const TEXT: Signature = (b) => !b.subarray(0, 8192).includes(0);

/** Signatures binaires (« magic bytes ») attendues pour chaque extension. */
const SIGNATURES: Record<string, Signature> = {
  pdf: startsWith(0x25, 0x50, 0x44, 0x46),
  png: startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  jpg: startsWith(0xff, 0xd8, 0xff),
  jpeg: startsWith(0xff, 0xd8, 0xff),
  gif: startsWith(0x47, 0x49, 0x46, 0x38),
  webp: (b) => startsWith(0x52, 0x49, 0x46, 0x46)(b) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  doc: OLE,
  xls: OLE,
  ppt: OLE,
  docx: ZIP,
  xlsx: ZIP,
  pptx: ZIP,
  zip: ZIP,
  txt: TEXT,
  csv: TEXT,
  webm: startsWith(0x1a, 0x45, 0xdf, 0xa3),
  ogg: startsWith(0x4f, 0x67, 0x67, 0x53),
  m4a: ISO_MEDIA,
};

export const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
/** Formats produits par l'enregistreur des navigateurs (Chrome/Firefox : webm/ogg, Safari : mp4). */
export const VOICE_EXTENSIONS = new Set(["webm", "ogg", "m4a"]);

export interface IncomingFile {
  name: string;
  bytes: Uint8Array;
  /** Message vocal enregistré dans l'application : formats audio admis hors liste des extensions. */
  voice?: boolean;
}

export interface ValidatedFile {
  originalName: string;
  extension: string;
  mimeType: string;
  size: number;
  isImage: boolean;
  bytes: Uint8Array;
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "fichier";
  const clean = base.normalize("NFC").replace(/[\u0000-\u001f<>:"|?*]/g, "_").trim();
  return (clean || "fichier").slice(0, 200);
}

export function validateFile(file: IncomingFile, policy: { maxFileSizeMb: number; allowedExtensions: string[] }): ValidatedFile {
  const originalName = sanitizeFileName(file.name);
  const extension = originalName.includes(".") ? originalName.split(".").pop()!.toLowerCase() : "";
  const allowed = policy.allowedExtensions.includes(extension) || (file.voice === true && VOICE_EXTENSIONS.has(extension));
  if (!extension || !allowed || !MIME_BY_EXTENSION[extension]) {
    throw DomainError.validation(`Type de fichier non autorisé : ${originalName}`);
  }
  if (file.bytes.byteLength === 0) throw DomainError.validation(`Fichier vide : ${originalName}`);
  if (file.bytes.byteLength > policy.maxFileSizeMb * 1024 * 1024) {
    throw DomainError.validation(`${originalName} dépasse la taille maximale de ${policy.maxFileSizeMb} Mo.`);
  }
  const signature = SIGNATURES[extension];
  if (signature && !signature(file.bytes)) {
    throw DomainError.validation(`Le contenu de ${originalName} ne correspond pas à son extension.`);
  }
  return {
    originalName,
    extension,
    mimeType: MIME_BY_EXTENSION[extension],
    size: file.bytes.byteLength,
    isImage: IMAGE_EXTENSIONS.has(extension),
    bytes: file.bytes,
  };
}

export const MAX_FILES_PER_MESSAGE = 10;

export interface StoredFile {
  storageKey: string;
  originalName: string;
  mimeType: string;
  size: number;
  sha256: string;
  isImage: boolean;
}

export interface FileStorage {
  save(bytes: Uint8Array, extension: string): Promise<{ storageKey: string; sha256: string }>;
  read(storageKey: string): Promise<Uint8Array>;
  remove(storageKey: string): Promise<void>;
}
