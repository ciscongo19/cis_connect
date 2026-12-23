import { DomainError } from "./errors";

/**
 * Shared kernel du contrôle d'accès : rôles, permissions et acteur authentifié.
 * Les affectations rôle → permissions sont stockées en base (role_permissions)
 * et initialisées à partir de DEFAULT_ROLE_PERMISSIONS ; chaque utilisateur peut en
 * outre recevoir ou se voir retirer des permissions individuellement (user_permissions).
 */

export const PERMISSIONS = {
  ADMINS_MANAGE: "admins.manage",
  USERS_MANAGE: "users.manage",
  DEPARTMENTS_MANAGE: "departments.manage",
  SETTINGS_MANAGE: "settings.manage",
  STATS_READ: "stats.read",
  AUDIT_READ: "audit.read",
  ANNOUNCEMENTS_PUBLISH: "announcements.publish",
  ANNOUNCEMENTS_PUBLISH_DEPARTMENT: "announcements.publish.department",
  GROUPS_CREATE: "groups.create",
  DIRECTORY_ALL: "directory.all",
  MESSAGES_SEND: "messages.send",
  FILES_SEND: "files.send",
  CALLS_START: "calls.start",
  MEETINGS_CREATE: "meetings.create",
  MEETINGS_JOIN: "meetings.join",
  STATUSES_PUBLISH: "statuses.publish",
  PERMISSIONS_MANAGE: "permissions.manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface PermissionModule {
  id: string;
  label: string;
  description: string;
  permissions: { code: Permission; description: string; /** Attribution ou retrait réservés à admins.manage. */ sensitive?: boolean }[];
}

/**
 * Catalogue des permissions, regroupées par module : seule source pour le serveur et l'interface.
 * Ajouter une fonction : une constante dans PERMISSIONS, une ligne ici, une migration qui crée la ligne en base.
 */
export const PERMISSION_MODULES: PermissionModule[] = [
  {
    id: "messaging",
    label: "Messagerie",
    description: "Discussions, fichiers et groupes",
    permissions: [
      { code: "messages.send", description: "Envoyer des messages" },
      { code: "files.send", description: "Envoyer des fichiers, des images et des messages vocaux" },
      { code: "groups.create", description: "Créer des groupes de discussion" },
      { code: "directory.all", description: "Contacter directement tout collaborateur, sans demande de discussion" },
    ],
  },
  {
    id: "calls",
    label: "Appels et réunions",
    description: "Audio, vidéo et salles de réunion",
    permissions: [
      { code: "calls.start", description: "Lancer des appels audio et vidéo" },
      { code: "meetings.create", description: "Organiser des réunions" },
      { code: "meetings.join", description: "Rejoindre des réunions" },
    ],
  },
  {
    id: "statuses",
    label: "Statuts",
    description: "Publications visibles 24 heures",
    permissions: [{ code: "statuses.publish", description: "Publier des statuts" }],
  },
  {
    id: "announcements",
    label: "Annonces",
    description: "Communication officielle",
    permissions: [
      { code: "announcements.publish", description: "Publier des annonces pour toute l'entreprise" },
      { code: "announcements.publish.department", description: "Publier des annonces pour son service" },
    ],
  },
  {
    id: "administration",
    label: "Administration",
    description: "Comptes, services et paramètres",
    permissions: [
      { code: "users.manage", description: "Créer, inviter, désactiver les comptes", sensitive: true },
      { code: "departments.manage", description: "Gérer les services et départements" },
      { code: "settings.manage", description: "Modifier les paramètres de sécurité et de stockage", sensitive: true },
      { code: "stats.read", description: "Consulter les statistiques d'utilisation" },
    ],
  },
  {
    id: "security",
    label: "Sécurité et audit",
    description: "Droits d'accès et traçabilité",
    permissions: [
      { code: "permissions.manage", description: "Attribuer ou retirer des permissions aux utilisateurs", sensitive: true },
      { code: "admins.manage", description: "Gérer les administrateurs et les rôles sensibles", sensitive: true },
      { code: "audit.read", description: "Consulter le journal d'audit", sensitive: true },
    ],
  },
];

const CATALOG = PERMISSION_MODULES.flatMap((m) => m.permissions);

export const PERMISSION_DESCRIPTIONS = Object.fromEntries(CATALOG.map((p) => [p.code, p.description])) as Record<Permission, string>;

export const ROLE_CODES = [
  "SUPER_ADMIN",
  "ADMIN",
  "DIRECTION",
  "MANAGER",
  "COLLABORATOR",
  "AUDITOR",
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: "Superadministrateur",
  ADMIN: "Administrateur CIS",
  DIRECTION: "Direction",
  MANAGER: "Responsable de service",
  COLLABORATOR: "Collaborateur",
  AUDITOR: "Auditeur habilité",
};

const ALL = Object.values(PERMISSIONS) as Permission[];
/** Fonctions de communication ouvertes à tous par défaut. */
const EVERYONE: Permission[] = ["groups.create", "messages.send", "files.send", "calls.start", "meetings.create", "meetings.join", "statuses.publish"];

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleCode, Permission[]> = {
  SUPER_ADMIN: ALL,
  ADMIN: [
    "users.manage",
    "departments.manage",
    "settings.manage",
    "stats.read",
    "audit.read",
    "permissions.manage",
    "directory.all",
    ...EVERYONE,
  ],
  // Chacun peut créer ses groupes et en devient l'administrateur. Aucun rôle du système ne donne de droit
  // sur un groupe ou une conversation : seul le rôle tenu dans le groupe compte (voir Conversation).
  DIRECTION: ["announcements.publish", "stats.read", ...EVERYONE],
  MANAGER: ["announcements.publish.department", ...EVERYONE],
  COLLABORATOR: EVERYONE,
  AUDITOR: ["audit.read", ...EVERYONE],
};

/** Rôles dont l'attribution exige la permission admins.manage. */
export const PRIVILEGED_ROLES: RoleCode[] = ["SUPER_ADMIN", "ADMIN", "AUDITOR"];

/** Permissions dont l'attribution ou le retrait individuel exige admins.manage. */
export const PRIVILEGED_PERMISSIONS: Permission[] = CATALOG.filter((p) => p.sensitive).map((p) => p.code);

export function isPermission(value: string): value is Permission {
  return value in PERMISSION_DESCRIPTIONS;
}

/** Ajustement individuel : permission accordée en plus des rôles, ou retirée malgré eux. */
export type PermissionEffect = "GRANT" | "DENY";

export interface PermissionOverride {
  permission: Permission;
  effect: PermissionEffect;
}

/** Permissions effectives = permissions des rôles + accordées − retirées. */
export function effectivePermissions(fromRoles: Iterable<Permission>, overrides: readonly PermissionOverride[]): Permission[] {
  const result = new Set(fromRoles);
  for (const o of overrides) {
    if (o.effect === "GRANT") result.add(o.permission);
    else result.delete(o.permission);
  }
  return [...result];
}

export function isRoleCode(value: string): value is RoleCode {
  return (ROLE_CODES as readonly string[]).includes(value);
}

/** Utilisateur authentifié tel que vu par la couche application. */
export interface Actor {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  avatarColor: string;
  avatarUrl: string | null;
  departmentId: string | null;
  roles: RoleCode[];
  permissions: Permission[];
  sessionId: string;
}

export function can(actor: Actor, permission: Permission): boolean {
  return actor.permissions.includes(permission);
}

export function assertCan(actor: Actor, permission: Permission, message?: string): void {
  if (!can(actor, permission)) throw DomainError.forbidden(message);
}

/** Visibilité des collaborateurs : tous, ou seulement les membres des groupes de l'acteur. */
export function seesEveryone(actor: Actor): boolean {
  return can(actor, PERMISSIONS.DIRECTORY_ALL);
}

export function fullName(user: { firstName: string; lastName: string }): string {
  return `${user.firstName} ${user.lastName}`.trim();
}
