import { DomainError } from "@/shared/domain/errors";
import type { Actor } from "@/shared/domain/access";
import type { AuditLogger, Clock, RateLimiter, RealtimePublisher } from "@/shared/application/ports";
import { generateToken, hashToken } from "@/shared/application/tokens";
import type { SettingsService } from "@/modules/organization/application/settings-service";
import type { PasswordHasher, SessionRepository, UserRepository } from "../domain/repositories";
import { normalizeEmail } from "../domain/value-objects";

const TOUCH_INTERVAL_MS = 5 * 60_000;
const INVALID = "Identifiants invalides ou compte désactivé.";

export interface LoginCommand {
  email: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
}

export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly hasher: PasswordHasher,
    private readonly settings: SettingsService,
    private readonly audit: AuditLogger,
    private readonly realtime: RealtimePublisher,
    private readonly clock: Clock,
    private readonly ipLimiter: RateLimiter,
  ) {}

  async login(command: LoginCommand): Promise<{ token: string; expiresAt: Date }> {
    if (!this.ipLimiter.consume(`login:${command.ip ?? "unknown"}`)) throw DomainError.rateLimited();

    const now = this.clock.now();
    const policy = await this.settings.get();
    let email: string;
    try {
      email = normalizeEmail(command.email);
    } catch {
      throw DomainError.unauthenticated(INVALID);
    }

    const user = await this.users.findByEmail(email);
    if (!user) {
      // Vérification factice : temps de réponse identique, compte existant ou non.
      await this.hasher.verify(await this.getDummyHash(), command.password);
      await this.audit.record({ actorId: null, action: "auth.login_failed", ip: command.ip, metadata: { email, reason: "unknown_user" } });
      throw DomainError.unauthenticated(INVALID);
    }

    try {
      user.assertCanAuthenticate(now);
    } catch (error) {
      await this.audit.record({ actorId: user.id, action: "auth.login_blocked", targetType: "user", targetId: user.id, ip: command.ip, metadata: { status: user.status } });
      throw error;
    }

    if (!(await this.hasher.verify(user.passwordHash, command.password))) {
      user.recordFailedLogin(now, policy);
      await this.users.save(user);
      await this.audit.record({ actorId: user.id, action: "auth.login_failed", targetType: "user", targetId: user.id, ip: command.ip, metadata: { reason: "bad_password", locked: user.isLocked(now) } });
      throw DomainError.unauthenticated(INVALID);
    }

    user.recordSuccessfulLogin(now);
    await this.users.save(user);
    this.ipLimiter.reset(`login:${command.ip ?? "unknown"}`);

    const { token, hash } = generateToken();
    const expiresAt = new Date(now.getTime() + policy.sessionTtlHours * 3_600_000);
    const session = await this.sessions.create({
      userId: user.id,
      tokenHash: hash,
      userAgent: command.userAgent?.slice(0, 255) ?? null,
      ip: command.ip,
      expiresAt,
    });
    await this.audit.record({ actorId: user.id, action: "auth.login", targetType: "session", targetId: session.id, ip: command.ip });
    return { token, expiresAt };
  }

  /** Résout l'acteur d'un jeton de session ; null si absent, expiré, révoqué ou compte désactivé. */
  async resolveActor(token: string | undefined | null): Promise<Actor | null> {
    if (!token || token.length > 200) return null;
    const session = await this.sessions.findByTokenHash(hashToken(token));
    const now = this.clock.now();
    if (!session || session.revokedAt || session.expiresAt <= now) return null;
    const actor = await this.users.loadActor(session.userId, session.id);
    if (!actor) return null;
    if (now.getTime() - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.sessions.touch(session.id, now);
    }
    return actor;
  }

  async logout(token: string | undefined | null, ip: string | null): Promise<void> {
    if (!token) return;
    const session = await this.sessions.findByTokenHash(hashToken(token));
    if (!session || session.revokedAt) return;
    await this.sessions.revoke(session.id, this.clock.now());
    await this.audit.record({ actorId: session.userId, action: "auth.logout", targetType: "session", targetId: session.id, ip });
  }

  touchLastSeen(userId: string) {
    return this.users.touchLastSeen(userId, this.clock.now());
  }

  listSessions(actor: Actor) {
    return this.sessions.listActiveForUser(actor.id, this.clock.now());
  }

  async revokeSession(actor: Actor, sessionId: string, ip: string | null): Promise<void> {
    const sessions = await this.sessions.listActiveForUser(actor.id, this.clock.now());
    if (!sessions.some((s) => s.id === sessionId)) throw DomainError.notFound("Session introuvable.");
    await this.sessions.revoke(sessionId, this.clock.now());
    this.realtime.toUsers([actor.id], { type: "session:revoked", payload: { sessionId } });
    await this.audit.record({ actorId: actor.id, action: "auth.session_revoked", targetType: "session", targetId: sessionId, ip });
  }

  private getDummyHash(): Promise<string> {
    return (this.dummyHash ??= this.hasher.hash("cis-connect-dummy-password-1"));
  }
}
