import { randomBytes } from "node:crypto";
import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import {
  assertCan,
  can,
  PERMISSIONS,
  PRIVILEGED_PERMISSIONS,
  PRIVILEGED_ROLES,
  ROLE_CODES,
  type Actor,
  type Permission,
  type PermissionOverride,
  type RoleCode,
} from "@/shared/domain/access";
import type { AuditLogger, Clock, RealtimePublisher } from "@/shared/application/ports";
import { generateToken, hashToken } from "@/shared/application/tokens";
import type { SettingsService } from "@/modules/organization/application/settings-service";
import type {
  InvitationRepository,
  PasswordHasher,
  PasswordResetRepository,
  SessionRepository,
  UserListFilter,
  UserRepository,
} from "../domain/repositories";
import { assertPasswordPolicy, baseUsername, normalizeEmail, normalizePersonName, pickAvatarColor } from "../domain/value-objects";

const ACTIVATION_TTL_MS = 72 * 3_600_000;
const INVITATION_TTL_MS = 7 * 24 * 3_600_000;

const createInput = z.object({
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  jobTitle: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(40).nullish(),
  departmentId: z.string().max(30).nullish(),
  role: z.enum(ROLE_CODES),
});

const updateInput = z.object({
  jobTitle: z.string().trim().max(120).nullish(),
  departmentId: z.string().max(30).nullish(),
  roles: z.array(z.enum(ROLE_CODES)).min(1),
});

const permissionCodes = Object.values(PERMISSIONS) as [Permission, ...Permission[]];

const overridesInput = z.object({
  overrides: z.array(z.object({ permission: z.enum(permissionCodes), effect: z.enum(["GRANT", "DENY"]) })).max(permissionCodes.length),
});

const inviteInput = z.object({
  email: z.string(),
  role: z.enum(ROLE_CODES),
  departmentId: z.string().max(30).nullish(),
  conversationId: z.string().max(30).nullish(),
});

const acceptInput = z.object({ firstName: z.string(), lastName: z.string(), password: z.string() });

const registerInput = acceptInput.extend({ email: z.string() });

/** Droit d'inviter vers un groupe : décidé par le rôle tenu dans le groupe, jamais par le rôle système. */
export interface GroupAccess {
  canManage(actor: Actor, conversationId: string): Promise<boolean>;
}

/** Groupes à rejoindre une fois le compte créé (invitations ciblant un groupe). */
export interface AccountCreated {
  userId: string;
  email: string;
  status: "ACTIVE" | "PENDING";
  conversationIds: string[];
}

/** Administration des comptes : création, invitations, rôles, désactivation. */
export class UserAdminService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly invitations: InvitationRepository,
    private readonly resets: PasswordResetRepository,
    private readonly hasher: PasswordHasher,
    private readonly settings: SettingsService,
    private readonly audit: AuditLogger,
    private readonly realtime: RealtimePublisher,
    private readonly clock: Clock,
    private readonly appUrl: string,
    private readonly groupAccess: GroupAccess,
  ) {}

  list(actor: Actor, filter: UserListFilter) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    return this.users.list(filter);
  }

  roleMatrix(actor: Actor) {
    if (!can(actor, PERMISSIONS.DEPARTMENTS_MANAGE)) assertCan(actor, PERMISSIONS.PERMISSIONS_MANAGE);
    return this.users.roleMatrix();
  }

  /** Ajustements individuels de tous les utilisateurs concernés (page Permissions). */
  permissionAssignments(actor: Actor) {
    assertCan(actor, PERMISSIONS.PERMISSIONS_MANAGE);
    return this.users.listPermissionOverrides();
  }

  /**
   * Remplace les permissions accordées / retirées individuellement à un utilisateur.
   * On ne peut ni modifier ses propres permissions, ni accorder une permission qu'on ne détient pas ;
   * les permissions sensibles et les comptes à rôle sensible exigent admins.manage.
   */
  async setPermissions(actor: Actor, userId: string, input: unknown, ip: string | null) {
    assertCan(actor, PERMISSIONS.PERMISSIONS_MANAGE);
    const parsed = overridesInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Permissions invalides.");
    if (userId === actor.id) throw DomainError.conflict("Vous ne pouvez pas modifier vos propres permissions.");
    const user = await this.users.findById(userId);
    if (!user) throw DomainError.notFound("Utilisateur introuvable.");
    this.assertMayGrant(actor, [...user.roles]);

    const next = new Map<Permission, PermissionOverride>(parsed.data.overrides.map((o) => [o.permission, o]));
    const before = await this.users.permissionOverrides(userId);
    const previous = new Map(before.map((o) => [o.permission, o.effect]));
    const changed = [...new Set([...previous.keys(), ...next.keys()])].filter((p) => previous.get(p) !== next.get(p)?.effect);
    if (changed.length === 0) return;
    if (changed.some((p) => PRIVILEGED_PERMISSIONS.includes(p)) && !can(actor, PERMISSIONS.ADMINS_MANAGE)) {
      throw DomainError.forbidden("Seul un superadministrateur peut attribuer ou retirer les permissions d'administration et d'audit.");
    }
    const notHeld = changed.filter((p) => next.get(p)?.effect === "GRANT" && !can(actor, p));
    if (notHeld.length > 0) throw DomainError.forbidden("Vous ne pouvez pas accorder une permission que vous ne détenez pas.");

    const overrides = [...next.values()];
    await this.users.setPermissionOverrides(userId, overrides);
    await this.audit.record({
      actorId: actor.id,
      action: "user.permissions_changed",
      targetType: "user",
      targetId: userId,
      ip,
      metadata: {
        granted: overrides.filter((o) => o.effect === "GRANT").map((o) => o.permission),
        denied: overrides.filter((o) => o.effect === "DENY").map((o) => o.permission),
        changed,
      },
    });
    // Effet immédiat : les connexions temps réel et l'interface de la personne suivent sans reconnexion.
    this.realtime.toUsers([userId], { type: "permissions:updated", payload: {} });
  }

  /** Annuaire : tout collaborateur connecté voit l'ensemble des comptes actifs (la prise de contact passe par une demande). */
  async directory(_actor: Actor, query?: string, departmentId?: string) {
    const users = await this.users.list({ query, departmentId, status: "ACTIVE" });
    return users.map(({ lastLoginAt: _a, status: _s, ...user }) => ({ ...user, online: this.realtime.isOnline(user.id) }));
  }

  async create(actor: Actor, input: unknown, ip: string | null) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    const parsed = createInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données du compte invalides.");
    this.assertMayGrant(actor, [parsed.data.role]);
    const email = normalizeEmail(parsed.data.email);
    if (await this.users.findByEmail(email)) throw DomainError.conflict("Un compte existe déjà avec cette adresse.");
    const firstName = normalizePersonName(parsed.data.firstName, "Prénom");
    const lastName = normalizePersonName(parsed.data.lastName, "Nom");

    const { defaultAccent: accent } = await this.settings.get();
    const user = await this.users.create({
      accent,
      email,
      username: await this.uniqueUsername(firstName, lastName),
      firstName,
      lastName,
      jobTitle: parsed.data.jobTitle || null,
      phone: parsed.data.phone || null,
      avatarColor: pickAvatarColor(email),
      // Mot de passe inutilisable : l'utilisateur le définit via son lien d'activation.
      passwordHash: await this.hasher.hash(randomBytes(32).toString("hex")),
      status: "ACTIVE",
      departmentId: parsed.data.departmentId || null,
      roles: [parsed.data.role],
    });
    const activationLink = await this.issueResetLink(user.id);
    await this.audit.record({ actorId: actor.id, action: "user.created", targetType: "user", targetId: user.id, ip, metadata: { email, role: parsed.data.role } });
    return { id: user.id, activationLink };
  }

  async update(actor: Actor, userId: string, input: unknown, ip: string | null) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    const parsed = updateInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données invalides.");
    const user = await this.users.findById(userId);
    if (!user) throw DomainError.notFound("Utilisateur introuvable.");

    const before = [...user.roles];
    const added = parsed.data.roles.filter((r) => !before.includes(r));
    const removed = before.filter((r) => !parsed.data.roles.includes(r));
    this.assertMayGrant(actor, [...added, ...removed]);
    if (removed.includes("SUPER_ADMIN") && (await this.users.countByRole("SUPER_ADMIN", "ACTIVE")) <= 1) {
      throw DomainError.conflict("Impossible de retirer le dernier superadministrateur.");
    }

    user.assignRoles(parsed.data.roles);
    user.updateProfile({ jobTitle: parsed.data.jobTitle || null, departmentId: parsed.data.departmentId || null });
    await this.users.save(user);
    await this.audit.record({
      actorId: actor.id,
      action: added.length || removed.length ? "user.roles_changed" : "user.updated",
      targetType: "user",
      targetId: userId,
      ip,
      metadata: { added, removed },
    });
  }

  async setStatus(actor: Actor, userId: string, status: "ACTIVE" | "DISABLED", ip: string | null) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    if (userId === actor.id) throw DomainError.conflict("Vous ne pouvez pas modifier le statut de votre propre compte.");
    const user = await this.users.findById(userId);
    if (!user) throw DomainError.notFound("Utilisateur introuvable.");
    this.assertMayGrant(actor, [...user.roles]);
    const now = this.clock.now();
    if (status === "DISABLED") {
      user.disable();
      await this.users.save(user);
      const revoked = await this.sessions.revokeAllForUser(userId, now);
      this.realtime.toUsers([userId], { type: "session:revoked", payload: {} });
      this.realtime.disconnectUser(userId);
      await this.audit.record({ actorId: actor.id, action: "user.disabled", targetType: "user", targetId: userId, ip, metadata: { sessionsRevoked: revoked } });
    } else {
      user.enable();
      await this.users.save(user);
      await this.audit.record({ actorId: actor.id, action: "user.enabled", targetType: "user", targetId: userId, ip });
    }
  }

  async createResetLink(actor: Actor, userId: string, ip: string | null) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    const user = await this.users.findById(userId);
    if (!user) throw DomainError.notFound("Utilisateur introuvable.");
    this.assertMayGrant(actor, [...user.roles]);
    const link = await this.issueResetLink(userId);
    await this.audit.record({ actorId: actor.id, action: "user.reset_link_created", targetType: "user", targetId: userId, ip });
    return { link };
  }

  async invite(actor: Actor, input: unknown, ip: string | null) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    const parsed = inviteInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Invitation invalide.");
    this.assertMayGrant(actor, [parsed.data.role]);
    if (parsed.data.conversationId && !(await this.groupAccess.canManage(actor, parsed.data.conversationId))) {
      throw DomainError.forbidden("Seuls les administrateurs du groupe peuvent y inviter quelqu'un.");
    }
    const email = normalizeEmail(parsed.data.email);
    if (await this.users.findByEmail(email)) throw DomainError.conflict("Cette personne a déjà un compte : un administrateur du groupe peut l'y ajouter depuis les informations du groupe.");
    const { token, hash } = generateToken();
    const invitation = await this.invitations.create({
      email,
      tokenHash: hash,
      roleCode: parsed.data.role,
      departmentId: parsed.data.departmentId || null,
      conversationId: parsed.data.conversationId || null,
      invitedById: actor.id,
      expiresAt: new Date(this.clock.now().getTime() + INVITATION_TTL_MS),
    });
    await this.audit.record({
      actorId: actor.id,
      action: "invitation.created",
      targetType: "invitation",
      targetId: invitation.id,
      ip,
      metadata: { email, role: parsed.data.role, conversationId: invitation.conversationId },
    });
    return { id: invitation.id, link: `${this.appUrl}/invitation/${token}`, email };
  }

  /** État de l'inscription libre, affiché sur la page de connexion. */
  async registrationPolicy() {
    const s = await this.settings.get();
    return { enabled: s.selfRegistration, domains: s.registrationEmailDomains, requiresApproval: s.registrationRequiresApproval, passwordMinLength: s.passwordMinLength };
  }

  /**
   * Inscription libre (« Créer un compte ») : rôle Collaborateur, sans service.
   * Selon les paramètres : domaines e-mail autorisés et validation par un administrateur.
   * Les invitations en attente pour cette adresse sont honorées (groupes rejoints automatiquement).
   */
  async register(input: unknown, ip: string | null): Promise<AccountCreated> {
    const policy = await this.settings.get();
    if (!policy.selfRegistration) throw DomainError.forbidden("L'inscription libre est désactivée. Demandez une invitation à l'administration.");
    const parsed = registerInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Champs manquants.");
    const email = normalizeEmail(parsed.data.email);
    const domain = email.split("@")[1];
    if (policy.registrationEmailDomains.length > 0 && !policy.registrationEmailDomains.includes(domain)) {
      throw DomainError.validation(`Utilisez votre adresse professionnelle (${policy.registrationEmailDomains.map((d) => `@${d}`).join(", ")}).`);
    }
    assertPasswordPolicy(parsed.data.password, policy.passwordMinLength);
    if (await this.users.findByEmail(email)) throw DomainError.conflict("Un compte existe déjà avec cette adresse. Connectez-vous.");

    const now = this.clock.now();
    const invitations = await this.invitations.listPendingForEmail(email, now);
    // Une invitation de l'administration vaut validation et fixe le rôle et le service.
    const invited = invitations[0];
    const status = invited || !policy.registrationRequiresApproval ? "ACTIVE" : "PENDING";
    const firstName = normalizePersonName(parsed.data.firstName, "Prénom");
    const lastName = normalizePersonName(parsed.data.lastName, "Nom");
    const { defaultAccent: accent } = await this.settings.get();
    const user = await this.users.create({
      accent,
      email,
      username: await this.uniqueUsername(firstName, lastName),
      firstName,
      lastName,
      jobTitle: null,
      phone: null,
      avatarColor: pickAvatarColor(email),
      passwordHash: await this.hasher.hash(parsed.data.password),
      status,
      departmentId: invited?.departmentId ?? null,
      roles: [invited?.roleCode ?? "COLLABORATOR"],
    });
    for (const invitation of invitations) await this.invitations.markAccepted(invitation.id, now);
    await this.audit.record({ actorId: user.id, action: "account.registered", targetType: "user", targetId: user.id, ip, metadata: { status, invitations: invitations.length } });
    return { userId: user.id, email, status, conversationIds: invitations.flatMap((i) => (i.conversationId ? [i.conversationId] : [])) };
  }

  listInvitations(actor: Actor) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    return this.invitations.listPending(this.clock.now());
  }

  async revokeInvitation(actor: Actor, id: string, ip: string | null) {
    assertCan(actor, PERMISSIONS.USERS_MANAGE);
    const invitation = await this.invitations.findById(id);
    if (!invitation || invitation.acceptedAt || invitation.revokedAt) throw DomainError.notFound("Invitation introuvable.");
    await this.invitations.revoke(id, this.clock.now());
    await this.audit.record({ actorId: actor.id, action: "invitation.revoked", targetType: "invitation", targetId: id, ip });
  }

  async getInvitation(token: string) {
    const invitation = await this.invitations.findByTokenHash(hashToken(token));
    if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= this.clock.now()) return null;
    return { email: invitation.email };
  }

  async acceptInvitation(token: string, input: unknown, ip: string | null): Promise<AccountCreated> {
    const invitation = await this.invitations.findByTokenHash(hashToken(token));
    const now = this.clock.now();
    if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= now) {
      throw DomainError.notFound("Invitation invalide ou expirée.");
    }
    const parsed = acceptInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Champs manquants.");
    const { passwordMinLength } = await this.settings.get();
    assertPasswordPolicy(parsed.data.password, passwordMinLength);
    if (await this.users.findByEmail(invitation.email)) throw DomainError.conflict("Ce compte existe déjà.");
    const firstName = normalizePersonName(parsed.data.firstName, "Prénom");
    const lastName = normalizePersonName(parsed.data.lastName, "Nom");
    const { defaultAccent: accent } = await this.settings.get();
    const user = await this.users.create({
      accent,
      email: invitation.email,
      username: await this.uniqueUsername(firstName, lastName),
      firstName,
      lastName,
      jobTitle: null,
      phone: null,
      avatarColor: pickAvatarColor(invitation.email),
      passwordHash: await this.hasher.hash(parsed.data.password),
      status: "ACTIVE",
      departmentId: invitation.departmentId,
      roles: [invitation.roleCode],
    });
    // Toutes les invitations de cette adresse (plusieurs groupes possibles) sont honorées.
    const invitations = await this.invitations.listPendingForEmail(invitation.email, now);
    for (const i of invitations) await this.invitations.markAccepted(i.id, now);
    await this.audit.record({ actorId: user.id, action: "invitation.accepted", targetType: "invitation", targetId: invitation.id, ip });
    return { userId: user.id, email: invitation.email, status: "ACTIVE", conversationIds: invitations.flatMap((i) => (i.conversationId ? [i.conversationId] : [])) };
  }

  async isResetTokenValid(token: string) {
    return (await this.resets.findValid(hashToken(token), this.clock.now())) !== null;
  }

  async completeReset(token: string, password: string, ip: string | null) {
    const now = this.clock.now();
    const reset = await this.resets.findValid(hashToken(token), now);
    if (!reset) throw DomainError.notFound("Lien invalide ou expiré.");
    const { passwordMinLength } = await this.settings.get();
    assertPasswordPolicy(password, passwordMinLength);
    const user = await this.users.findById(reset.userId);
    if (!user || !user.isActive()) throw DomainError.notFound("Lien invalide ou expiré.");
    user.changePassword(await this.hasher.hash(password), now);
    await this.users.save(user);
    await this.resets.markUsed(reset.id, now);
    await this.sessions.revokeAllForUser(user.id, now);
    await this.audit.record({ actorId: user.id, action: "account.password_reset", targetType: "user", targetId: user.id, ip });
  }

  /** Seuls les détenteurs de admins.manage peuvent attribuer ou retirer un rôle sensible. */
  private assertMayGrant(actor: Actor, roles: RoleCode[]) {
    if (roles.some((r) => PRIVILEGED_ROLES.includes(r)) && !can(actor, PERMISSIONS.ADMINS_MANAGE)) {
      throw DomainError.forbidden("Seul un superadministrateur peut gérer les rôles d'administration et d'audit.");
    }
  }

  private async issueResetLink(userId: string) {
    const { token, hash } = generateToken();
    await this.resets.create({ userId, tokenHash: hash, expiresAt: new Date(this.clock.now().getTime() + ACTIVATION_TTL_MS) });
    return `${this.appUrl}/activation/${token}`;
  }

  private async uniqueUsername(firstName: string, lastName: string) {
    const base = baseUsername(firstName, lastName);
    let candidate = base;
    for (let i = 2; await this.users.usernameExists(candidate); i++) candidate = `${base}${i}`;
    return candidate;
  }
}
