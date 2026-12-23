import type { Accent } from "@/shared/domain/appearance";
import type { Actor, PermissionOverride, RoleCode } from "@/shared/domain/access";
import type { User, UserProps, UserStatus } from "./user";

export type NewUser = Omit<UserProps, "id" | "failedLogins" | "lockedUntil" | "lastLoginAt" | "passwordChangedAt" | "presenceMode" | "pushEnabled" | "pushPreview" | "theme" | "accent" | "avatarKey"> & { accent?: Accent };

export interface UserListFilter {
  query?: string;
  status?: UserStatus;
  departmentId?: string;
  /** Restreint aux personnes partageant au moins un groupe actif avec cet utilisateur. */
  sharingGroupWith?: string;
}

export interface UserListItem {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  jobTitle: string | null;
  phone: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  status: UserStatus;
  departmentId: string | null;
  departmentName: string | null;
  roles: RoleCode[];
  lastLoginAt: Date | null;
  lastSeenAt: Date | null;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  usernameExists(username: string): Promise<boolean>;
  create(user: NewUser): Promise<User>;
  save(user: User): Promise<void>;
  list(filter: UserListFilter): Promise<UserListItem[]>;
  countByRole(role: RoleCode, status?: UserStatus): Promise<number>;
  /** Projection Actor (rôles + permissions effectives : role_permissions ajustées par user_permissions). */
  loadActor(userId: string, sessionId: string): Promise<Actor | null>;
  touchLastSeen(userId: string, at: Date): Promise<void>;
  /** Impose une couleur à tous les comptes ; retourne le nombre de comptes modifiés. */
  setAccentForAll(accent: Accent): Promise<number>;
  /** Matrice effective rôles → permissions (table role_permissions). */
  permissionOverrides(userId: string): Promise<PermissionOverride[]>;
  /** Remplace l'ensemble des ajustements individuels de l'utilisateur. */
  setPermissionOverrides(userId: string, overrides: PermissionOverride[]): Promise<void>;
  /** Utilisateurs ayant au moins un ajustement individuel. */
  listPermissionOverrides(): Promise<{ userId: string; overrides: PermissionOverride[] }[]>;
  roleMatrix(): Promise<{ roles: { code: string; label: string }[]; permissions: { code: string; description: string; roles: string[] }[] }>;
}

export interface SessionRecord {
  id: string;
  userId: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface SessionRepository {
  create(data: { userId: string; tokenHash: string; userAgent: string | null; ip: string | null; expiresAt: Date }): Promise<SessionRecord>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  touch(id: string, at: Date): Promise<void>;
  revoke(id: string, at: Date): Promise<void>;
  revokeAllForUser(userId: string, at: Date, exceptSessionId?: string): Promise<number>;
  listActiveForUser(userId: string, now: Date): Promise<SessionRecord[]>;
  countActive(now: Date): Promise<number>;
}

export interface InvitationRecord {
  id: string;
  email: string;
  roleCode: RoleCode;
  departmentId: string | null;
  /** Groupe que l'invité rejoint automatiquement en créant son compte. */
  conversationId: string | null;
  invitedById: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface InvitationRepository {
  create(data: Omit<InvitationRecord, "id" | "acceptedAt" | "revokedAt" | "createdAt"> & { tokenHash: string }): Promise<InvitationRecord>;
  findByTokenHash(tokenHash: string): Promise<InvitationRecord | null>;
  findById(id: string): Promise<InvitationRecord | null>;
  listPendingForEmail(email: string, now: Date): Promise<InvitationRecord[]>;
  markAccepted(id: string, at: Date): Promise<void>;
  revoke(id: string, at: Date): Promise<void>;
  listPending(now: Date): Promise<(InvitationRecord & { invitedByName: string; departmentName: string | null; groupTitle: string | null })[]>;
}

export interface PasswordResetRepository {
  create(data: { userId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  findValid(tokenHash: string, now: Date): Promise<{ id: string; userId: string } | null>;
  markUsed(id: string, at: Date): Promise<void>;
}

export interface PushSubscriptionRepository {
  upsert(data: { userId: string; endpoint: string; p256dh: string; auth: string; userAgent: string | null }): Promise<void>;
  remove(userId: string, endpoint: string): Promise<void>;
  countForUser(userId: string): Promise<number>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}
