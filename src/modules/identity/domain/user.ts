import { DomainError } from "@/shared/domain/errors";
import type { RoleCode } from "@/shared/domain/access";
import type { Accent, ThemeMode } from "@/shared/domain/appearance";

export type UserStatus = "ACTIVE" | "DISABLED" | "PENDING";
export type PresenceMode = "AUTO" | "AWAY" | "DND";

export interface UserProps {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  jobTitle: string | null;
  phone: string | null;
  avatarColor: string;
  avatarKey: string | null;
  passwordHash: string;
  status: UserStatus;
  departmentId: string | null;
  failedLogins: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  passwordChangedAt: Date;
  presenceMode: PresenceMode;
  pushEnabled: boolean;
  pushPreview: boolean;
  theme: ThemeMode;
  accent: Accent;
  roles: RoleCode[];
}

export interface LockoutPolicy {
  maxFailedLogins: number;
  lockoutMinutes: number;
}

/** Agrégat Utilisateur : porte les règles de connexion, verrouillage et désactivation. */
export class User {
  private constructor(private props: UserProps) {}

  static restore(props: UserProps): User {
    return new User({ ...props, roles: [...props.roles] });
  }

  get id() { return this.props.id; }
  get email() { return this.props.email; }
  get username() { return this.props.username; }
  get firstName() { return this.props.firstName; }
  get lastName() { return this.props.lastName; }
  get fullName() { return `${this.props.firstName} ${this.props.lastName}`.trim(); }
  get passwordHash() { return this.props.passwordHash; }
  get status() { return this.props.status; }
  get roles(): readonly RoleCode[] { return this.props.roles; }
  get departmentId() { return this.props.departmentId; }

  snapshot(): Readonly<UserProps> {
    return { ...this.props, roles: [...this.props.roles] };
  }

  isActive(): boolean {
    return this.props.status === "ACTIVE";
  }

  isLocked(now: Date): boolean {
    return this.props.lockedUntil !== null && this.props.lockedUntil > now;
  }

  /** Vérifie que le compte peut ouvrir une session (avant la vérification du mot de passe). */
  assertCanAuthenticate(now: Date): void {
    if (this.props.status === "PENDING") {
      throw DomainError.unauthenticated("Votre compte est en attente de validation par l'administration CIS.");
    }
    if (!this.isActive()) throw DomainError.unauthenticated("Identifiants invalides ou compte désactivé.");
    if (this.isLocked(now)) {
      throw DomainError.rateLimited("Compte temporairement verrouillé après plusieurs échecs. Réessayez plus tard.");
    }
  }

  recordFailedLogin(now: Date, policy: LockoutPolicy): void {
    this.props.failedLogins += 1;
    if (this.props.failedLogins >= policy.maxFailedLogins) {
      this.props.lockedUntil = new Date(now.getTime() + policy.lockoutMinutes * 60_000);
      this.props.failedLogins = 0;
    }
  }

  recordSuccessfulLogin(now: Date): void {
    this.props.failedLogins = 0;
    this.props.lockedUntil = null;
    this.props.lastLoginAt = now;
  }

  changePassword(passwordHash: string, now: Date): void {
    this.props.passwordHash = passwordHash;
    this.props.passwordChangedAt = now;
    this.props.failedLogins = 0;
    this.props.lockedUntil = null;
  }

  /** Désactive un compte actif, ou refuse une inscription en attente. */
  disable(): void {
    if (this.props.status === "DISABLED") throw DomainError.conflict("Ce compte est déjà désactivé.");
    this.props.status = "DISABLED";
  }

  /** Active un compte désactivé, ou valide une inscription en attente. */
  enable(): void {
    if (this.isActive()) throw DomainError.conflict("Ce compte est déjà actif.");
    this.props.status = "ACTIVE";
    this.props.failedLogins = 0;
    this.props.lockedUntil = null;
  }

  assignRoles(roles: RoleCode[]): void {
    const unique = [...new Set(roles)];
    if (unique.length === 0) throw DomainError.validation("Un utilisateur doit avoir au moins un rôle.");
    this.props.roles = unique;
  }

  updateProfile(data: Partial<Pick<UserProps, "firstName" | "lastName" | "jobTitle" | "phone" | "departmentId" | "avatarColor">>): void {
    Object.assign(this.props, data);
  }

  /** Remplace la photo de profil ; retourne la clé de l'ancienne pour suppression. */
  setAvatar(avatarKey: string | null): string | null {
    const previous = this.props.avatarKey;
    this.props.avatarKey = avatarKey;
    return previous;
  }

  updatePreferences(data: Partial<Pick<UserProps, "presenceMode" | "pushEnabled" | "pushPreview" | "theme" | "accent">>): void {
    Object.assign(this.props, data);
  }
}
