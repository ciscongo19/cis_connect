import "dotenv/config";
import { hash } from "@node-rs/argon2";
import { prisma } from "../src/shared/infrastructure/prisma";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  ROLE_CODES,
  ROLE_LABELS,
  type RoleCode,
} from "../src/shared/domain/access";
import { pickAvatarColor } from "../src/modules/identity/domain/value-objects";

/**
 * Initialisation idempotente : rôles, permissions, services et comptes de démonstration.
 * Mot de passe des comptes de démonstration : SEED_PASSWORD (défaut CisConnect2026).
 */
if (process.env.NODE_ENV === "production" && !process.env.SEED_PASSWORD) {
  throw new Error("SEED_PASSWORD est obligatoire en production : le mot de passe par défaut est public.");
}
const PASSWORD = process.env.SEED_PASSWORD ?? "CisConnect2026";

const DEPARTMENTS = [
  { name: "Direction Générale", description: "Pilotage et communication institutionnelle" },
  { name: "Informatique", description: "Systèmes, réseaux et développement" },
  { name: "Finances", description: "Comptabilité, trésorerie et contrôle de gestion" },
  { name: "Ressources Humaines", description: "Recrutement, paie et formation" },
  { name: "Commercial", description: "Ventes et relation clients" },
];

const USERS: { email: string; firstName: string; lastName: string; jobTitle: string; department: string; role: RoleCode }[] = [
  { email: "admin@cis-congo.cg", firstName: "Admin", lastName: "CIS", jobTitle: "Superadministrateur", department: "Informatique", role: "SUPER_ADMIN" },
  { email: "dg@cis-congo.cg", firstName: "Grâce", lastName: "Mabiala", jobTitle: "Directrice générale", department: "Direction Générale", role: "DIRECTION" },
  { email: "it@cis-congo.cg", firstName: "Patrick", lastName: "Nkounkou", jobTitle: "Responsable informatique", department: "Informatique", role: "MANAGER" },
  { email: "dev@cis-congo.cg", firstName: "Sarah", lastName: "Ibara", jobTitle: "Développeuse", department: "Informatique", role: "COLLABORATOR" },
  { email: "finance@cis-congo.cg", firstName: "Jean", lastName: "Moukala", jobTitle: "Comptable", department: "Finances", role: "COLLABORATOR" },
  { email: "rh@cis-congo.cg", firstName: "Chloé", lastName: "Bouanga", jobTitle: "Chargée RH", department: "Ressources Humaines", role: "COLLABORATOR" },
  { email: "audit@cis-congo.cg", firstName: "Paul", lastName: "Samba", jobTitle: "Auditeur interne", department: "Finances", role: "AUDITOR" },
];

async function main() {
  // Permissions & rôles
  for (const [code, description] of Object.entries(PERMISSION_DESCRIPTIONS)) {
    await prisma.permission.upsert({ where: { code }, create: { code, description }, update: { description } });
  }
  const permissions = await prisma.permission.findMany();
  for (const code of ROLE_CODES) {
    const role = await prisma.role.upsert({
      where: { code },
      create: { code, label: ROLE_LABELS[code] },
      update: { label: ROLE_LABELS[code] },
    });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: permissions
        .filter((p) => (DEFAULT_ROLE_PERMISSIONS[code] as string[]).includes(p.code))
        .map((p) => ({ roleId: role.id, permissionId: p.id })),
    });
  }

  // Services
  const departments = new Map<string, string>();
  for (const d of DEPARTMENTS) {
    const row = await prisma.department.upsert({ where: { name: d.name }, create: d, update: {} });
    departments.set(d.name, row.id);
  }

  // Comptes
  const passwordHash = await hash(PASSWORD, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });
  const roles = new Map((await prisma.role.findMany()).map((r) => [r.code, r.id]));
  const ids: Record<string, string> = {};
  for (const u of USERS) {
    const username = `${u.firstName}.${u.lastName}`.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const user = await prisma.user.upsert({
      where: { email: u.email },
      create: {
        email: u.email,
        username,
        firstName: u.firstName,
        lastName: u.lastName,
        jobTitle: u.jobTitle,
        avatarColor: pickAvatarColor(u.email),
        passwordHash,
        departmentId: departments.get(u.department),
        roles: { create: [{ roleId: roles.get(u.role)! }] },
      },
      update: {},
    });
    ids[u.email] = user.id;
  }
  await prisma.department.update({ where: { id: departments.get("Informatique")! }, data: { managerId: ids["it@cis-congo.cg"] } });
  await prisma.department.update({ where: { id: departments.get("Direction Générale")! }, data: { managerId: ids["dg@cis-congo.cg"] } });

  // Contenu de démonstration (une seule fois)
  if ((await prisma.conversation.count()) === 0) {
    const team = [ids["it@cis-congo.cg"], ids["dev@cis-congo.cg"], ids["admin@cis-congo.cg"], ids["dg@cis-congo.cg"]];
    const group = await prisma.conversation.create({
      data: {
        type: "GROUP",
        title: "Équipe Informatique",
        description: "Coordination des projets techniques de CIS.",
        rules: "Restez professionnels. Partagez les documents dans ce fil plutôt que par e-mail.",
        createdById: ids["it@cis-congo.cg"],
        members: { create: team.map((userId, i) => ({ userId, role: i === 0 ? "OWNER" : "MEMBER", joinedAt: new Date(Date.now() - 2 * 3_600_000) })) },
      },
    });
    const script: [string, string][] = [
      ["it@cis-congo.cg", "Bonjour à tous ! Point sur le lancement de CIS Connect cette semaine."],
      ["dev@cis-congo.cg", "La messagerie privée et les groupes sont prêts pour la recette."],
      ["dg@cis-congo.cg", "Excellent travail. @patrick.nkounkou pouvez-vous organiser la formation des administrateurs ?"],
      ["it@cis-congo.cg", "C'est noté, je propose jeudi à 10h."],
    ];
    let at = Date.now() - 60 * 60_000;
    for (const [email, body] of script) {
      at += 5 * 60_000;
      await prisma.message.create({
        data: {
          conversationId: group.id,
          authorId: ids[email],
          body,
          createdAt: new Date(at),
          receipts: { create: team.filter((id) => id !== ids[email]).map((userId) => ({ userId, deliveredAt: new Date(at), readAt: new Date(at) })) },
        },
      });
    }
    await prisma.conversation.update({ where: { id: group.id }, data: { lastMessageAt: new Date(at) } });

    await prisma.announcement.create({
      data: {
        title: "Bienvenue sur CIS Connect",
        body: "CIS Connect devient l'outil officiel de communication interne. Merci d'y centraliser vos échanges professionnels et vos documents de travail.",
        priority: "IMPORTANT",
        requiresAck: true,
        authorId: ids["dg@cis-congo.cg"],
      },
    });
  }

  console.log(`✔ Seed terminé. Comptes de démonstration (mot de passe : ${PASSWORD}) :`);
  for (const u of USERS) console.log(`   ${u.role.padEnd(13)} ${u.email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
