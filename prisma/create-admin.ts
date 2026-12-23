import "dotenv/config";
import { hash } from "@node-rs/argon2";
import { prisma } from "../src/shared/infrastructure/prisma";
import { DEFAULT_SETTINGS } from "../src/modules/organization/domain/platform-settings";
import { assertPasswordPolicy, baseUsername, normalizeEmail, normalizePersonName, pickAvatarColor } from "../src/modules/identity/domain/value-objects";

/**
 * Premier compte d'une installation de production : superadministrateur, sans aucune donnée de démonstration
 * (`prisma/seed.ts` crée, lui, des comptes de démonstration partageant le même mot de passe).
 * Rôles et permissions d'abord : `npm run db:permissions`. Le mot de passe passe par l'environnement,
 * jamais par la ligne de commande, visible dans la liste des processus.
 *   ADMIN_EMAIL=… ADMIN_FIRST_NAME=… ADMIN_LAST_NAME=… ADMIN_PASSWORD=… npm run db:admin
 */
async function main() {
  const email = normalizeEmail(process.env.ADMIN_EMAIL ?? "");
  const firstName = normalizePersonName(process.env.ADMIN_FIRST_NAME ?? "", "Prénom");
  const lastName = normalizePersonName(process.env.ADMIN_LAST_NAME ?? "", "Nom");
  const password = process.env.ADMIN_PASSWORD ?? "";
  assertPasswordPolicy(password, DEFAULT_SETTINGS.passwordMinLength);

  const role = await prisma.role.findUnique({ where: { code: "SUPER_ADMIN" } });
  if (!role) throw new Error("Rôles absents : lancez d'abord npm run db:permissions.");

  const existing = await prisma.user.count({ where: { roles: { some: { roleId: role.id } } } });
  if (existing > 0) {
    console.log("Un superadministrateur existe déjà : aucun compte créé.");
    return;
  }

  const base = baseUsername(firstName, lastName);
  let username = base;
  for (let i = 2; await prisma.user.findUnique({ where: { username } }); i++) username = `${base}${i}`;

  await prisma.user.create({
    data: {
      email,
      username,
      firstName,
      lastName,
      avatarColor: pickAvatarColor(email),
      passwordHash: await hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
      roles: { create: [{ roleId: role.id }] },
    },
  });
  console.log(`Superadministrateur créé : ${email}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
