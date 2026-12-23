import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Instances mises en cache par classe de client générée : le rechargement à chaud réutilise
 * la connexion, mais après un `prisma generate` (nouvelle classe) une instance neuve est créée,
 * sans quoi l'ancien client en mémoire ignorerait les nouveaux modèles et relations.
 */
const globalForPrisma = globalThis as unknown as { __cisPrismaByClient?: Map<unknown, PrismaClient> };
const clients = (globalForPrisma.__cisPrismaByClient ??= new Map());

function createClient(): PrismaClient {
  const url = new URL(process.env.DATABASE_URL ?? "mysql://root:@localhost:3306/cis_connect");
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    connectionLimit: 10,
    // MySQL 8 (caching_sha2_password) sans TLS : la clé publique se récupère auprès du serveur.
    // Seulement en local : à distance, cette clé pourrait être substituée sur le réseau.
    allowPublicKeyRetrieval: ["localhost", "127.0.0.1", "::1"].includes(url.hostname),
    // Développement : chaque rechargement à chaud peut créer un nouveau client (nouvelle classe générée)
    // et l'ancien pool n'est jamais fermé. On libère les connexions inactives pour ne pas saturer
    // MySQL (max_connections) ; en production, pool fixe.
    ...(process.env.NODE_ENV === "production" ? {} : { minimumIdle: 0, idleTimeout: 60 }),
  });
  return new PrismaClient({ adapter });
}

/** Client partagé par tous les modules chargés avec la même version du client généré. */
export const prisma: PrismaClient = clients.get(PrismaClient) ?? clients.set(PrismaClient, createClient()).get(PrismaClient)!;
