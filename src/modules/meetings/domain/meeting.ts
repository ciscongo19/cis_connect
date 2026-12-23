import { DomainError } from "@/shared/domain/errors";

export type MeetingState = "UPCOMING" | "LIVE" | "ENDED" | "CANCELLED";

export const MIN_MEETING_MINUTES = 15;
export const MAX_MEETING_MINUTES = 480;
export const INSTANT_MEETING_MINUTES = 60;
/** Une réunion reste accessible un moment après l'heure de fin prévue (réunion qui déborde). */
export const MEETING_GRACE_MS = 2 * 3_600_000;
/** Rappel à l'organisateur avant le début. */
export const MEETING_REMINDER_MS = 10 * 60_000;

const CODE_LETTERS = "abcdefghijkmnpqrstuvwxyz";
const CODE_PATTERN = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/** Code du lien de réunion, façon Google Meet : abc-defg-hij. */
export function generateMeetingCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const letters = Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
  return `${letters.slice(0, 3)}-${letters.slice(3, 7)}-${letters.slice(7)}`;
}

export function isMeetingCode(value: unknown): value is string {
  return typeof value === "string" && CODE_PATTERN.test(value);
}

/** Lien complet, code avec tirets ou dix lettres saisies à la suite → code de réunion ; null sinon. */
export function parseMeetingCode(input: string): string | null {
  const value = input.trim().toLowerCase();
  const found = value.match(/[a-z]{3}-[a-z]{4}-[a-z]{3}/)?.[0];
  if (found) return found;
  return /^[a-z]{10}$/.test(value) ? `${value.slice(0, 3)}-${value.slice(3, 7)}-${value.slice(7)}` : null;
}

export const MEETING_REACTIONS = ["👍", "👏", "❤️", "😂", "😮", "🎉", "🙏", "🤔"] as const;
export const MAX_MEETING_CHAT_LENGTH = 500;
export const MAX_GUEST_NAME_LENGTH = 60;

export function isMeetingReaction(value: unknown): boolean {
  return (MEETING_REACTIONS as readonly unknown[]).includes(value);
}

/** Nom affiché d'un invité sans compte : il le choisit, le suffixe l'empêche de passer pour un collègue. */
export function normalizeGuestName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").trim().replace(/\s+/g, " ") : "";
  if (name.length < 2) throw DomainError.validation("Indiquez votre nom (2 caractères minimum).");
  if (name.length > MAX_GUEST_NAME_LENGTH) throw DomainError.validation(`Nom trop long (${MAX_GUEST_NAME_LENGTH} caractères maximum).`);
  return name;
}

/** Message du chat de réunion ; null s'il est vide. */
export function normalizeMeetingChat(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;
  return text.length > MAX_MEETING_CHAT_LENGTH ? text.slice(0, MAX_MEETING_CHAT_LENGTH) : text;
}

export interface MeetingDetails {
  title: string;
  description: string | null;
  startsAt: Date;
  durationMinutes: number;
}

export function normalizeMeetingDetails(input: { title: string; description?: string | null; startsAt: Date; durationMinutes: number }, now: Date): MeetingDetails {
  const title = input.title.trim().replace(/\s+/g, " ");
  if (title.length < 2 || title.length > 120) throw DomainError.validation("Le titre de la réunion doit contenir entre 2 et 120 caractères.");
  const description = input.description?.trim() || null;
  if (description && description.length > 1000) throw DomainError.validation("Description trop longue (1000 caractères max).");
  if (Number.isNaN(input.startsAt.getTime())) throw DomainError.validation("Date de réunion invalide.");
  if (input.startsAt.getTime() < now.getTime() - 5 * 60_000) throw DomainError.validation("Choisissez une date à venir.");
  if (input.startsAt.getTime() > now.getTime() + 366 * 86_400_000) throw DomainError.validation("Une réunion se programme au plus un an à l'avance.");
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < MIN_MEETING_MINUTES || input.durationMinutes > MAX_MEETING_MINUTES) {
    throw DomainError.validation(`La durée doit être comprise entre ${MIN_MEETING_MINUTES} minutes et ${MAX_MEETING_MINUTES / 60} heures.`);
  }
  return { title, description, startsAt: input.startsAt, durationMinutes: input.durationMinutes };
}

export function meetingState(meeting: { startsAt: Date; durationMinutes: number; cancelledAt: Date | null; endedAt?: Date | null }, now: Date): MeetingState {
  if (meeting.cancelledAt) return "CANCELLED";
  if (meeting.endedAt) return "ENDED";
  const end = meeting.startsAt.getTime() + meeting.durationMinutes * 60_000;
  if (now.getTime() > end + MEETING_GRACE_MS) return "ENDED";
  return now >= meeting.startsAt ? "LIVE" : "UPCOMING";
}

/** Comme sur Google Meet, on peut entrer avant l'heure ; seules les réunions annulées ou terminées sont fermées. */
export function assertJoinable(meeting: { startsAt: Date; durationMinutes: number; cancelledAt: Date | null; endedAt?: Date | null }, now: Date): void {
  const state = meetingState(meeting, now);
  if (state === "CANCELLED") throw DomainError.conflict("Cette réunion a été annulée.");
  if (state === "ENDED") throw DomainError.conflict("Cette réunion est terminée.");
}
