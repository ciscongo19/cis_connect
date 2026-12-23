import { DomainError } from "@/shared/domain/errors";

/** Un statut disparaît automatiquement au bout de 24 heures, comme sur WhatsApp. */
export const STATUS_TTL_MS = 24 * 3_600_000;
export const MAX_STATUS_TEXT = 700;
export const STATUS_IMAGE_POLICY = { maxFileSizeMb: 10, allowedExtensions: ["png", "jpg", "jpeg", "webp", "gif"] };

export const STATUS_BACKGROUNDS = {
  violet: "linear-gradient(135deg, #7c3aed, #c026d3)",
  ocean: "linear-gradient(135deg, #0ea5e9, #1e40af)",
  sunset: "linear-gradient(135deg, #f97316, #db2777)",
  forest: "linear-gradient(135deg, #059669, #065f46)",
  night: "linear-gradient(135deg, #334155, #0f172a)",
} as const;

export type StatusBackground = keyof typeof STATUS_BACKGROUNDS;

export function isStatusBackground(value: unknown): value is StatusBackground {
  return typeof value === "string" && Object.hasOwn(STATUS_BACKGROUNDS, value);
}

/** Texte seul, image seule ou image légendée. */
export function normalizeStatusText(raw: string | null | undefined, hasImage: boolean): string | null {
  const text = (raw ?? "").replace(/\r\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (!text && !hasImage) throw DomainError.validation("Écrivez un texte ou choisissez une image.");
  if (text.length > MAX_STATUS_TEXT) throw DomainError.validation(`Un statut ne dépasse pas ${MAX_STATUS_TEXT} caractères.`);
  return text || null;
}
