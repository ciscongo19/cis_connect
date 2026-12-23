import { prisma } from "@/shared/infrastructure/prisma";
import { fullName } from "@/shared/domain/access";
import type { DepartmentProps, DepartmentRepository, DepartmentSummary } from "../domain/department";

const select = { id: true, name: true, description: true, managerId: true } as const;

export class PrismaDepartmentRepository implements DepartmentRepository {
  async list(): Promise<DepartmentSummary[]> {
    const rows = await prisma.department.findMany({
      orderBy: { name: "asc" },
      include: {
        manager: { select: { firstName: true, lastName: true } },
        _count: { select: { users: { where: { status: "ACTIVE" } } } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      managerId: row.managerId,
      managerName: row.manager ? fullName(row.manager) : null,
      memberCount: row._count.users,
    }));
  }

  findById(id: string): Promise<DepartmentProps | null> {
    return prisma.department.findUnique({ where: { id }, select });
  }

  findByName(name: string): Promise<DepartmentProps | null> {
    return prisma.department.findUnique({ where: { name }, select });
  }

  create(data: Omit<DepartmentProps, "id">): Promise<DepartmentProps> {
    return prisma.department.create({ data, select });
  }

  update(id: string, data: Omit<DepartmentProps, "id">): Promise<DepartmentProps> {
    return prisma.department.update({ where: { id }, data, select });
  }

  async delete(id: string): Promise<void> {
    await prisma.department.delete({ where: { id } });
  }
}
