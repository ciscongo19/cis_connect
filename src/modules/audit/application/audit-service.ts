import { assertCan, PERMISSIONS, type Actor } from "@/shared/domain/access";

export interface AuditFilter {
  action?: string;
  actorQuery?: string;
  from?: Date;
  to?: Date;
  page: number;
}

export interface AuditRow {
  id: string;
  createdAt: Date;
  action: string;
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  metadata: unknown;
}

export interface AuditQueries {
  list(filter: AuditFilter, pageSize: number): Promise<{ rows: AuditRow[]; total: number }>;
  actions(): Promise<string[]>;
  verify(): Promise<{ ok: boolean; checked: number; brokenAt?: string }>;
}

export const AUDIT_PAGE_SIZE = 50;

/** Consultation du journal : réservée aux habilitations audit.read, en lecture seule. */
export class AuditService {
  constructor(private readonly queries: AuditQueries) {}

  list(actor: Actor, filter: AuditFilter) {
    assertCan(actor, PERMISSIONS.AUDIT_READ);
    return this.queries.list(filter, AUDIT_PAGE_SIZE);
  }

  actions(actor: Actor) {
    assertCan(actor, PERMISSIONS.AUDIT_READ);
    return this.queries.actions();
  }

  verify(actor: Actor) {
    assertCan(actor, PERMISSIONS.AUDIT_READ);
    return this.queries.verify();
  }
}
