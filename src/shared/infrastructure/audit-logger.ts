import { createHmac } from "node:crypto";
import type { AuditEntry, AuditLogger } from "@/shared/application/ports";
import { prisma } from "./prisma";

const GENESIS = "0".repeat(64);

function secret(): string {
  if (process.env.AUDIT_SECRET) return process.env.AUDIT_SECRET;
  // Un secret connu rendrait le journal falsifiable : valeur de repli réservée au développement.
  if (process.env.NODE_ENV === "production") throw new Error("AUDIT_SECRET manquant.");
  return "cis-connect-dev-audit-secret";
}

/** Sérialisation à clés triées : MySQL réordonne les clés des colonnes JSON. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.keys(value as object)
        .sort()
        .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

export function computeAuditHash(
  prevHash: string,
  row: { actorId: string | null; action: string; targetType: string | null; targetId: string | null; ip: string | null; metadata: unknown; createdAt: Date },
): string {
  const payload = JSON.stringify([
    prevHash,
    row.actorId,
    row.action,
    row.targetType,
    row.targetId,
    row.ip,
    canonical(row.metadata ?? null),
    row.createdAt.toISOString(),
  ]);
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

/**
 * Journal d'audit en ajout seul. Chaque entrée contient le HMAC de la précédente :
 * toute modification ou suppression d'une ligne casse la chaîne et devient détectable.
 * Les écritures sont sérialisées dans le processus pour garantir l'ordre de la chaîne.
 */
class PrismaAuditLogger implements AuditLogger {
  private queue: Promise<void> = Promise.resolve();

  record(entry: AuditEntry): Promise<void> {
    const task = this.queue.then(() => this.write(entry));
    this.queue = task.catch((error) => {
      console.error("[audit] écriture impossible", error);
    });
    return task;
  }

  private async write(entry: AuditEntry): Promise<void> {
    const last = await prisma.auditLog.findFirst({ orderBy: { id: "desc" }, select: { hash: true } });
    const prevHash = last?.hash ?? GENESIS;
    // Précision milliseconde, identique à DATETIME(3) : le hash reste vérifiable après relecture.
    const createdAt = new Date();
    const row = {
      actorId: entry.actorId,
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      ip: entry.ip ?? null,
      metadata: entry.metadata ?? null,
      createdAt,
    };
    await prisma.auditLog.create({
      data: {
        ...row,
        metadata: entry.metadata ? (entry.metadata as object) : undefined,
        prevHash,
        hash: computeAuditHash(prevHash, row),
      },
    });
  }
}

// Une seule file d'écriture par processus, même si le module est chargé par plusieurs bundles.
const holder = globalThis as unknown as { __cisAuditLogger?: AuditLogger };
export const auditLogger: AuditLogger = (holder.__cisAuditLogger ??= new PrismaAuditLogger());

/** Vérifie l'intégrité de la chaîne ; retourne l'id de la première ligne altérée. */
export async function verifyAuditChain(): Promise<{ ok: boolean; checked: number; brokenAt?: string }> {
  let prevHash = GENESIS;
  let checked = 0;
  let cursor: bigint | undefined;
  for (;;) {
    const rows = await prisma.auditLog.findMany({
      orderBy: { id: "asc" },
      take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      const expected = computeAuditHash(prevHash, row);
      if (row.prevHash !== prevHash || row.hash !== expected) {
        return { ok: false, checked, brokenAt: row.id.toString() };
      }
      prevHash = row.hash;
      checked++;
    }
    cursor = rows[rows.length - 1].id;
  }
  return { ok: true, checked };
}
