import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { can, PERMISSIONS, type Actor } from "@/shared/domain/access";

export type AnnouncementPriority = "NORMAL" | "IMPORTANT" | "URGENT";

export const announcementInput = z.object({
  title: z.string().trim().min(3, "Titre trop court.").max(200),
  body: z.string().trim().min(3, "Contenu trop court.").max(20_000),
  priority: z.enum(["NORMAL", "IMPORTANT", "URGENT"]).default("NORMAL"),
  requiresAck: z.boolean().default(false),
  departmentId: z.string().max(30).nullish(),
});

export type AnnouncementDraft = z.infer<typeof announcementInput>;

/** Toute l'entreprise : publication direction ; un service : son responsable ou la direction. */
export function assertCanPublish(actor: Actor, departmentId: string | null): void {
  if (can(actor, PERMISSIONS.ANNOUNCEMENTS_PUBLISH)) return;
  if (departmentId && departmentId === actor.departmentId && can(actor, PERMISSIONS.ANNOUNCEMENTS_PUBLISH_DEPARTMENT)) return;
  throw DomainError.forbidden(
    departmentId ? "Vous ne pouvez publier que pour votre propre service." : "Seule la direction peut publier une annonce générale.",
  );
}

export function canPublishSomething(actor: Actor): boolean {
  return can(actor, PERMISSIONS.ANNOUNCEMENTS_PUBLISH) || (can(actor, PERMISSIONS.ANNOUNCEMENTS_PUBLISH_DEPARTMENT) && actor.departmentId !== null);
}

export interface AnnouncementView {
  id: string;
  title: string;
  body: string;
  priority: AnnouncementPriority;
  requiresAck: boolean;
  departmentId: string | null;
  departmentName: string | null;
  authorId: string;
  authorName: string;
  publishedAt: Date;
  archivedAt: Date | null;
  readAt: Date | null;
  acknowledgedAt: Date | null;
  stats: { reads: number; acknowledgements: number; audience: number } | null;
}

export interface AnnouncementRepository {
  create(data: AnnouncementDraft & { authorId: string; departmentId: string | null }): Promise<{ id: string }>;
  findById(id: string): Promise<{ id: string; authorId: string; departmentId: string | null; archivedAt: Date | null; requiresAck: boolean } | null>;
  list(viewer: { id: string; departmentId: string | null }, options: { archived: boolean; query?: string; withStatsFor: (a: { authorId: string }) => boolean }): Promise<AnnouncementView[]>;
  audience(departmentId: string | null): Promise<string[]>;
  markRead(id: string, userId: string, at: Date): Promise<void>;
  acknowledge(id: string, userId: string, at: Date): Promise<void>;
  setArchived(id: string, at: Date | null): Promise<void>;
  pendingAcknowledgements(viewer: { id: string; departmentId: string | null }): Promise<number>;
}
