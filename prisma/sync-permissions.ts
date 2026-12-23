import "dotenv/config";
import { prisma } from "../src/shared/infrastructure/prisma";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_DESCRIPTIONS, ROLE_CODES, ROLE_LABELS } from "../src/shared/domain/access";

/**
 * Aligne permissions et rôles en base sur la matrice du code (shared/domain/access.ts),
 * sans toucher aux comptes, services ni contenus : `npm run db:permissions`.
 */
async function main() {
  for (const [code, description] of Object.entries(PERMISSION_DESCRIPTIONS)) {
    await prisma.permission.upsert({ where: { code }, create: { code, description }, update: { description } });
  }
  const permissions = await prisma.permission.findMany();
  for (const code of ROLE_CODES) {
    const role = await prisma.role.upsert({ where: { code }, create: { code, label: ROLE_LABELS[code] }, update: { label: ROLE_LABELS[code] } });
    const wanted = permissions.filter((p) => (DEFAULT_ROLE_PERMISSIONS[code] as string[]).includes(p.code));
    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId: role.id } }),
      prisma.rolePermission.createMany({ data: wanted.map((p) => ({ roleId: role.id, permissionId: p.id })) }),
    ]);
    console.log(`${code.padEnd(13)} ${wanted.map((p) => p.code).join(", ")}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
