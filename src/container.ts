/**
 * Racine de composition : seul endroit où les implémentations d'infrastructure
 * sont reliées aux services applicatifs. Partagée par Next.js et le serveur temps réel.
 */
import { systemClock } from "@/shared/application/ports";
import { auditLogger } from "@/shared/infrastructure/audit-logger";
import { socketRealtimePublisher } from "@/shared/infrastructure/realtime";
import { webPushSender } from "@/shared/infrastructure/push-sender";
import { MemoryRateLimiter } from "@/shared/infrastructure/rate-limiter";

import { SettingsService } from "@/modules/organization/application/settings-service";
import { DepartmentService } from "@/modules/organization/application/department-service";
import { StatsService } from "@/modules/organization/application/stats-service";
import { PrismaSettingsRepository } from "@/modules/organization/infrastructure/prisma-settings-repository";
import { PrismaDepartmentRepository } from "@/modules/organization/infrastructure/prisma-department-repository";
import { PrismaStatsQueries } from "@/modules/organization/infrastructure/prisma-stats-queries";

import { AuthService } from "@/modules/identity/application/auth-service";
import { AccountService } from "@/modules/identity/application/account-service";
import { ContactService } from "@/modules/contacts/application/contact-service";
import { PrismaContactQueries, PrismaContactRequestRepository } from "@/modules/contacts/infrastructure/prisma-contact-requests";
import { UserAdminService } from "@/modules/identity/application/user-admin-service";
import { Argon2PasswordHasher } from "@/modules/identity/infrastructure/argon2-password-hasher";
import { PrismaUserRepository } from "@/modules/identity/infrastructure/prisma-user-repository";
import { PrismaSessionRepository } from "@/modules/identity/infrastructure/prisma-session-repository";
import {
  PrismaInvitationRepository,
  PrismaPasswordResetRepository,
  PrismaPushSubscriptionRepository,
} from "@/modules/identity/infrastructure/prisma-token-repositories";

import { DocumentService } from "@/modules/documents/application/document-service";
import { LocalFileStorage } from "@/modules/documents/infrastructure/local-file-storage";
import { PrismaAttachmentRepository } from "@/modules/documents/infrastructure/prisma-attachment-repository";

import { NotificationService } from "@/modules/notifications/application/notification-service";
import { PrismaNotificationRepository } from "@/modules/notifications/infrastructure/prisma-notification-repository";

import { MessagingService } from "@/modules/messaging/application/messaging-service";
import {
  PrismaConversationRepository,
  PrismaMessageRepository,
  PrismaUserDirectory,
} from "@/modules/messaging/infrastructure/prisma-messaging-repositories";
import { PrismaMessagingQueries } from "@/modules/messaging/infrastructure/prisma-messaging-queries";

import { MeetingService } from "@/modules/meetings/application/meeting-service";
import { PrismaMeetingRepository } from "@/modules/meetings/infrastructure/prisma-meeting-repository";

import { StatusService } from "@/modules/statuses/application/status-service";
import { PrismaStatusRepository } from "@/modules/statuses/infrastructure/prisma-status-repository";

import { AnnouncementService } from "@/modules/announcements/application/announcement-service";
import { PrismaAnnouncementRepository } from "@/modules/announcements/infrastructure/prisma-announcement-repository";

import { AuditService } from "@/modules/audit/application/audit-service";
import { PrismaAuditQueries } from "@/modules/audit/infrastructure/prisma-audit-queries";

function build() {
  const clock = systemClock;
  const realtime = socketRealtimePublisher;
  const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

  const users = new PrismaUserRepository();
  const sessions = new PrismaSessionRepository();
  const hasher = new Argon2PasswordHasher();
  const avatarStorage = new LocalFileStorage(process.env.AVATAR_DIR ?? "storage/avatars");

  const settings = new SettingsService(new PrismaSettingsRepository(), auditLogger);
  const departments = new DepartmentService(new PrismaDepartmentRepository(), auditLogger);
  const stats = new StatsService(new PrismaStatsQueries(), realtime);

  const auth = new AuthService(users, sessions, hasher, settings, auditLogger, realtime, clock, new MemoryRateLimiter(30, 15 * 60_000));
  const account = new AccountService(
    users,
    sessions,
    new PrismaPushSubscriptionRepository(),
    hasher,
    settings,
    auditLogger,
    clock,
    avatarStorage,
  );
  const conversations = new PrismaConversationRepository();
  const userAdmin = new UserAdminService(
    users,
    sessions,
    new PrismaInvitationRepository(),
    new PrismaPasswordResetRepository(),
    hasher,
    settings,
    auditLogger,
    realtime,
    clock,
    appUrl,
    { canManage: async (actor, conversationId) => (await conversations.findById(conversationId))?.canManage(actor) ?? false },
  );

  const documents = new DocumentService(
    new LocalFileStorage(process.env.UPLOAD_DIR ?? "storage/uploads"),
    new PrismaAttachmentRepository(),
    settings,
    auditLogger,
  );
  const notifications = new NotificationService(new PrismaNotificationRepository(), realtime, webPushSender, clock);
  const messaging = new MessagingService(
    conversations,
    new PrismaMessageRepository(),
    new PrismaMessagingQueries(),
    new PrismaUserDirectory(),
    documents,
    notifications,
    settings,
    realtime,
    auditLogger,
    clock,
    avatarStorage,
  );
  const meetings = new MeetingService(new PrismaMeetingRepository(), notifications, auditLogger, clock);
  const statuses = new StatusService(
    new PrismaStatusRepository(),
    new LocalFileStorage(process.env.STATUS_DIR ?? "storage/statuses"),
    messaging,
    realtime,
    auditLogger,
    clock,
  );
  const contacts = new ContactService(
    new PrismaContactRequestRepository(),
    new PrismaContactQueries(),
    messaging,
    new PrismaUserDirectory(),
    notifications,
    realtime,
    auditLogger,
    clock,
  );
  const announcements = new AnnouncementService(new PrismaAnnouncementRepository(), notifications, realtime, auditLogger, clock);
  const audit = new AuditService(new PrismaAuditQueries());

  return { auth, account, userAdmin, settings, departments, stats, documents, notifications, messaging, contacts, announcements, audit, realtime, meetings, statuses };
}

export type Container = ReturnType<typeof build>;

let instance: Container | undefined;

export function container(): Container {
  return (instance ??= build());
}
