import { z } from "zod";
import { assertCan, PERMISSIONS, type Actor } from "@/shared/domain/access";
import { DomainError } from "@/shared/domain/errors";
import type { AuditLogger } from "@/shared/application/ports";
import { normalizeDepartmentName, type DepartmentRepository } from "../domain/department";

export const departmentInput = z.object({
  name: z.string(),
  description: z.string().trim().max(500).nullish(),
  managerId: z.string().max(30).nullish(),
});

export class DepartmentService {
  constructor(
    private readonly departments: DepartmentRepository,
    private readonly audit: AuditLogger,
  ) {}

  list() {
    return this.departments.list();
  }

  async create(actor: Actor, input: unknown, ip?: string | null) {
    assertCan(actor, PERMISSIONS.DEPARTMENTS_MANAGE);
    const data = this.parse(input);
    if (await this.departments.findByName(data.name)) throw DomainError.conflict("Un service porte déjà ce nom.");
    const created = await this.departments.create(data);
    await this.audit.record({ actorId: actor.id, action: "department.created", targetType: "department", targetId: created.id, ip, metadata: { name: created.name } });
    return created;
  }

  async update(actor: Actor, id: string, input: unknown, ip?: string | null) {
    assertCan(actor, PERMISSIONS.DEPARTMENTS_MANAGE);
    const existing = await this.departments.findById(id);
    if (!existing) throw DomainError.notFound("Service introuvable.");
    const data = this.parse(input);
    const homonym = await this.departments.findByName(data.name);
    if (homonym && homonym.id !== id) throw DomainError.conflict("Un service porte déjà ce nom.");
    const updated = await this.departments.update(id, data);
    await this.audit.record({ actorId: actor.id, action: "department.updated", targetType: "department", targetId: id, ip, metadata: { name: updated.name } });
    return updated;
  }

  async delete(actor: Actor, id: string, ip?: string | null) {
    assertCan(actor, PERMISSIONS.DEPARTMENTS_MANAGE);
    const existing = await this.departments.findById(id);
    if (!existing) throw DomainError.notFound("Service introuvable.");
    await this.departments.delete(id);
    await this.audit.record({ actorId: actor.id, action: "department.deleted", targetType: "department", targetId: id, ip, metadata: { name: existing.name } });
  }

  private parse(input: unknown) {
    const parsed = departmentInput.safeParse(input);
    if (!parsed.success) throw DomainError.validation("Données du service invalides.");
    return {
      name: normalizeDepartmentName(parsed.data.name),
      description: parsed.data.description || null,
      managerId: parsed.data.managerId || null,
    };
  }
}
