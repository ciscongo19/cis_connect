import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { assertCan, PERMISSIONS, type Actor } from "@/shared/domain/access";
import { avatarUrl } from "@/shared/domain/avatar";
import { isAccent, THEME_MODES, type Accent, type Appearance } from "@/shared/domain/appearance";
import type { AuditLogger, Clock } from "@/shared/application/ports";
import type { SettingsService } from "@/modules/organization/application/settings-service";
import { MIME_BY_EXTENSION, validateFile, type FileStorage, type IncomingFile } from "@/modules/documents/domain/file-policy";
import type { PasswordHasher, PushSubscriptionRepository, SessionRepository, UserRepository } from "../domain/repositories";
import { assertPasswordPolicy, AVATAR_COLORS, normalizePersonName } from "../domain/value-objects";

const profileInput = z.object({
  firstName: z.string(),
  lastName: z.string(),
  jobTitle: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(40).regex(/^[+\d\s().-]*$/, "Téléphone invalide").nullish(),
  avatarColor: z.enum(AVATAR_COLORS as [string, ...string[]]).optional(),
});

const preferencesInput = z.object({
  presenceMode: z.enum(["AUTO", "AWAY", "DND"]).optional(),
  pushEnabled: z.boolean().optional(),
  pushPreview: z.boolean().optional(),
  theme: z.enum(THEME_MODES).optional(),
  accent: z.custom<Accent>((value) => typeof value === "string" && isAccent(value)).optional(),
});

/** Photo de profil : recadrée et compressée par le navigateur, contrôlée ici (type réel, taille). */
const AVATAR_POLICY = { maxFileSizeMb: 2, allowedExtensions: ["png", "jpg", "jpeg", "webp"] };

const passwordInput = z.object({ currentPassword: z.string().min(1), newPassword: z.string() });

const pushInput = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(255), auth: z.string().max(255) }),
});

/** Cas d'usage du collaborateur sur son propre compte. */
export class AccountService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly pushSubscriptions: PushSubscriptionRepository,
    private readonly hasher: PasswordHasher,
    private readonly settings: SettingsService,
    private readonly audit: AuditLogger,
    private readonly clock: Clock,
    private readonly avatars: FileStorage,
  ) {}

  async getProfile(actor: Actor) {
    const user = await this.users.findById(actor.id);
    if (!user) throw DomainError.notFound();
    const { passwordHash: _hidden, failedLogins: _f, lockedUntil: _l, avatarKey, ...profile } = user.snapshot();
    const pushDevices = await this.pushSubscriptions.countForUser(actor.id);
    return { ...profile, avatarUrl: avatarUrl(actor.id, avatarKey), pushDevices };
  }

  async getAppearance(actor: Actor): Promise<Appearance> {
    const user = await this.users.findById(actor.id);
    if (!user) throw DomainError.notFound();
    const { theme, accent } = user.snapshot();
    return { theme, accent };
  }

  async updateProfile(actor: Actor, input: unknown) {
    const parsed = profileInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation(parsed.error.issues[0]?.message ?? "Profil invalide.");
    const user = await this.users.findById(actor.id);
    if (!user) throw DomainError.notFound();
    user.updateProfile({
      firstName: normalizePersonName(parsed.data.firstName, "Prénom"),
      lastName: normalizePersonName(parsed.data.lastName, "Nom"),
      jobTitle: parsed.data.jobTitle || null,
      phone: parsed.data.phone || null,
      ...(parsed.data.avatarColor ? { avatarColor: parsed.data.avatarColor } : {}),
    });
    await this.users.save(user);
  }

  /**
   * Impose une couleur à toute l'entreprise : comptes existants et nouveaux comptes.
   * Le mode (clair/sombre) reste un choix personnel ; chacun peut ensuite rechoisir sa couleur.
   */
  async applyAccentToAll(actor: Actor, input: unknown, ip: string | null) {
    assertCan(actor, PERMISSIONS.SETTINGS_MANAGE);
    const accent = (input as { accent?: unknown } | null)?.accent;
    if (typeof accent !== "string" || !isAccent(accent)) throw DomainError.validation("Couleur invalide.");
    await this.settings.update(actor, { ...(await this.settings.get()), defaultAccent: accent }, ip);
    const updated = await this.users.setAccentForAll(accent);
    await this.audit.record({ actorId: actor.id, action: "appearance.applied_to_all", targetType: "settings", ip, metadata: { accent, updated } });
    return { updated };
  }

  async setAvatar(actor: Actor, file: IncomingFile): Promise<{ avatarUrl: string | null }> {
    const image = validateFile(file, AVATAR_POLICY);
    const user = await this.users.findById(actor.id);
    if (!user) throw DomainError.notFound();
    const { storageKey } = await this.avatars.save(image.bytes, image.extension);
    const previous = user.setAvatar(storageKey);
    try {
      await this.users.save(user);
    } catch (error) {
      await this.avatars.remove(storageKey).catch(() => {});
      throw error;
    }
    if (previous) await this.avatars.remove(previous).catch(() => {});
    return { avatarUrl: avatarUrl(actor.id, storageKey) };
  }

  async removeAvatar(actor: Actor) {
    const user = await this.users.findById(actor.id);
    if (!user) throw DomainError.notFound();
    const previous = user.setAvatar(null);
    if (!previous) return;
    await this.users.save(user);
    await this.avatars.remove(previous).catch(() => {});
  }

  /** Photo d'un collègue : visible par tout utilisateur connecté (comme dans l'annuaire). */
  async readAvatar(userId: string) {
    const user = await this.users.findById(userId);
    const key = user?.snapshot().avatarKey;
    if (!key) throw DomainError.notFound("Aucune photo de profil.");
    const bytes = await this.avatars.read(key).catch(() => {
      throw DomainError.notFound("Photo indisponible.");
    });
    const extension = key.split(".").pop() ?? "";
    return { bytes, mimeType: MIME_BY_EXTENSION[extension] ?? "application/octet-stream" };
  }

  async updatePreferences(actor: Actor, input: unknown) {
    const parsed = preferencesInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Préférences invalides.");
    const user = await this.users.findById(actor.id);
    if (!user) throw DomainError.notFound();
    user.updatePreferences(parsed.data);
    await this.users.save(user);
  }

  async changePassword(actor: Actor, input: unknown, ip: string | null) {
    const parsed = passwordInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Champs manquants.");
    const user = await this.users.findById(actor.id);
    if (!user) throw DomainError.notFound();
    if (!(await this.hasher.verify(user.passwordHash, parsed.data.currentPassword))) {
      throw DomainError.validation("Mot de passe actuel incorrect.");
    }
    const { passwordMinLength } = await this.settings.get();
    assertPasswordPolicy(parsed.data.newPassword, passwordMinLength);
    const now = this.clock.now();
    user.changePassword(await this.hasher.hash(parsed.data.newPassword), now);
    await this.users.save(user);
    const revoked = await this.sessions.revokeAllForUser(actor.id, now, actor.sessionId);
    await this.audit.record({ actorId: actor.id, action: "account.password_changed", targetType: "user", targetId: actor.id, ip, metadata: { otherSessionsRevoked: revoked } });
  }

  async subscribePush(actor: Actor, input: unknown, userAgent: string | null) {
    const parsed = pushInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Abonnement push invalide.");
    await this.pushSubscriptions.upsert({
      userId: actor.id,
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      userAgent: userAgent?.slice(0, 255) ?? null,
    });
  }

  async unsubscribePush(actor: Actor, endpoint: string) {
    await this.pushSubscriptions.remove(actor.id, endpoint);
  }
}
