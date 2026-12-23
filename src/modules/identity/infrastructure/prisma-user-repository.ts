import { prisma } from "@/shared/infrastructure/prisma";
import { effectivePermissions, isPermission, isRoleCode, ROLE_CODES, type Actor, type Permission, type PermissionOverride, type RoleCode } from "@/shared/domain/access";
import type { Prisma } from "@/generated/prisma/client";
import { DEFAULT_APPEARANCE, isAccent, type Accent } from "@/shared/domain/appearance";
import { avatarUrl } from "@/shared/domain/avatar";
import { User, type UserStatus } from "../domain/user";
import type { NewUser, UserListFilter, UserListItem, UserRepository } from "../domain/repositories";

const withRoles = { roles: { include: { role: { select: { code: true } } } } } as const;

type UserRow = Prisma.UserGetPayload<{ include: typeof withRoles }>;

function toDomain(row: UserRow): User {
  return User.restore({
    id: row.id,
    email: row.email,
    username: row.username,
    firstName: row.firstName,
    lastName: row.lastName,
    jobTitle: row.jobTitle,
    phone: row.phone,
    avatarColor: row.avatarColor,
    avatarKey: row.avatarKey,
    passwordHash: row.passwordHash,
    status: row.status,
    departmentId: row.departmentId,
    failedLogins: row.failedLogins,
    lockedUntil: row.lockedUntil,
    lastLoginAt: row.lastLoginAt,
    passwordChangedAt: row.passwordChangedAt,
    presenceMode: row.presenceMode,
    pushEnabled: row.pushEnabled,
    pushPreview: row.pushPreview,
    theme: row.theme,
    accent: isAccent(row.accent) ? row.accent : DEFAULT_APPEARANCE.accent,
    roles: row.roles.map((r) => r.role.code).filter(isRoleCode),
  });
}

const overrideSelect = { effect: true, permission: { select: { code: true } } } as const;

function toOverrides(rows: { effect: "GRANT" | "DENY"; permission: { code: string } }[]): PermissionOverride[] {
  return rows.flatMap((r) => (isPermission(r.permission.code) ? [{ permission: r.permission.code, effect: r.effect }] : []));
}

async function roleIds(codes: readonly RoleCode[]): Promise<string[]> {
  const roles = await prisma.role.findMany({ where: { code: { in: [...codes] } }, select: { id: true } });
  return roles.map((r) => r.id);
}

export class PrismaUserRepository implements UserRepository {
  async findById(id: string) {
    const row = await prisma.user.findUnique({ where: { id }, include: withRoles });
    return row ? toDomain(row) : null;
  }

  async findByEmail(email: string) {
    const row = await prisma.user.findUnique({ where: { email }, include: withRoles });
    return row ? toDomain(row) : null;
  }

  async usernameExists(username: string) {
    return (await prisma.user.count({ where: { username } })) > 0;
  }

  async create(user: NewUser) {
    const ids = await roleIds(user.roles);
    const row = await prisma.user.create({
      data: {
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        jobTitle: user.jobTitle,
        phone: user.phone,
        avatarColor: user.avatarColor,
        accent: user.accent,
        passwordHash: user.passwordHash,
        status: user.status,
        departmentId: user.departmentId,
        roles: { create: ids.map((roleId) => ({ roleId })) },
      },
      include: withRoles,
    });
    return toDomain(row);
  }

  async save(user: User) {
    const s = user.snapshot();
    const ids = await roleIds(s.roles);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: s.id },
        data: {
          firstName: s.firstName,
          lastName: s.lastName,
          jobTitle: s.jobTitle,
          phone: s.phone,
          avatarColor: s.avatarColor,
          avatarKey: s.avatarKey,
          passwordHash: s.passwordHash,
          status: s.status,
          departmentId: s.departmentId,
          failedLogins: s.failedLogins,
          lockedUntil: s.lockedUntil,
          lastLoginAt: s.lastLoginAt,
          passwordChangedAt: s.passwordChangedAt,
          presenceMode: s.presenceMode,
          pushEnabled: s.pushEnabled,
          pushPreview: s.pushPreview,
          theme: s.theme,
          accent: s.accent,
        },
      }),
      prisma.userRole.deleteMany({ where: { userId: s.id, roleId: { notIn: ids } } }),
      prisma.userRole.createMany({ data: ids.map((roleId) => ({ userId: s.id, roleId })), skipDuplicates: true }),
    ]);
  }

  async list(filter: UserListFilter): Promise<UserListItem[]> {
    const q = filter.query?.trim();
    const rows = await prisma.user.findMany({
      where: {
        status: filter.status,
        departmentId: filter.departmentId,
        ...(filter.sharingGroupWith
          ? {
              id: { not: filter.sharingGroupWith },
              memberships: {
                some: {
                  leftAt: null,
                  conversation: { type: "GROUP", members: { some: { userId: filter.sharingGroupWith, leftAt: null } } },
                },
              },
            }
          : {}),
        ...(q
          ? {
              OR: [
                { firstName: { contains: q } },
                { lastName: { contains: q } },
                { email: { contains: q } },
                { username: { contains: q } },
                { jobTitle: { contains: q } },
              ],
            }
          : {}),
      },
      include: { ...withRoles, department: { select: { name: true } } },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 500,
    });
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      username: row.username,
      firstName: row.firstName,
      lastName: row.lastName,
      jobTitle: row.jobTitle,
      phone: row.phone,
      avatarColor: row.avatarColor,
      avatarUrl: avatarUrl(row.id, row.avatarKey),
      status: row.status,
      departmentId: row.departmentId,
      departmentName: row.department?.name ?? null,
      roles: row.roles.map((r) => r.role.code).filter(isRoleCode),
      lastLoginAt: row.lastLoginAt,
      lastSeenAt: row.lastSeenAt,
    }));
  }

  countByRole(role: RoleCode, status?: UserStatus) {
    return prisma.user.count({ where: { status, roles: { some: { role: { code: role } } } } });
  }

  async loadActor(userId: string, sessionId: string): Promise<Actor | null> {
    const row = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: {
          include: { role: { select: { code: true, permissions: { select: { permission: { select: { code: true } } } } } } },
        },
        permissionOverrides: { select: overrideSelect },
      },
    });
    if (!row || row.status !== "ACTIVE") return null;
    const fromRoles = new Set<Permission>();
    for (const ur of row.roles) for (const rp of ur.role.permissions) fromRoles.add(rp.permission.code as Permission);
    const permissions = effectivePermissions(fromRoles, toOverrides(row.permissionOverrides));
    return {
      id: row.id,
      email: row.email,
      username: row.username,
      firstName: row.firstName,
      lastName: row.lastName,
      avatarColor: row.avatarColor,
      avatarUrl: avatarUrl(row.id, row.avatarKey),
      departmentId: row.departmentId,
      roles: row.roles.map((r) => r.role.code).filter(isRoleCode),
      permissions,
      sessionId,
    };
  }

  async permissionOverrides(userId: string) {
    return toOverrides(await prisma.userPermission.findMany({ where: { userId }, select: overrideSelect }));
  }

  async setPermissionOverrides(userId: string, overrides: PermissionOverride[]) {
    const permissions = await prisma.permission.findMany({ where: { code: { in: overrides.map((o) => o.permission) } }, select: { id: true, code: true } });
    const idByCode = new Map(permissions.map((p) => [p.code, p.id]));
    await prisma.$transaction([
      prisma.userPermission.deleteMany({ where: { userId } }),
      prisma.userPermission.createMany({
        data: overrides.flatMap((o) => {
          const permissionId = idByCode.get(o.permission);
          return permissionId ? [{ userId, permissionId, effect: o.effect }] : [];
        }),
      }),
    ]);
  }

  async listPermissionOverrides() {
    const rows = await prisma.userPermission.findMany({ select: { userId: true, ...overrideSelect }, orderBy: { assignedAt: "asc" } });
    const byUser = new Map<string, typeof rows>();
    for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row]);
    return [...byUser].map(([userId, list]) => ({ userId, overrides: toOverrides(list) }));
  }

  async roleMatrix() {
    const [roles, permissions] = await Promise.all([
      prisma.role.findMany({ select: { code: true, label: true } }),
      prisma.permission.findMany({
        orderBy: { code: "asc" },
        select: { code: true, description: true, roles: { select: { role: { select: { code: true } } } } },
      }),
    ]);
    const order: string[] = [...ROLE_CODES];
    return {
      roles: roles.sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)),
      permissions: permissions.map((p) => ({ code: p.code, description: p.description ?? p.code, roles: p.roles.map((r) => r.role.code) })),
    };
  }

  async setAccentForAll(accent: Accent) {
    const { count } = await prisma.user.updateMany({ data: { accent } });
    return count;
  }

  async touchLastSeen(userId: string, at: Date) {
    await prisma.user.update({ where: { id: userId }, data: { lastSeenAt: at } });
  }
}
