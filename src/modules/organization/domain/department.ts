import { DomainError } from "@/shared/domain/errors";

export interface DepartmentProps {
  id: string;
  name: string;
  description: string | null;
  managerId: string | null;
}

export interface DepartmentSummary extends DepartmentProps {
  managerName: string | null;
  memberCount: number;
}

export function normalizeDepartmentName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) {
    throw DomainError.validation("Le nom du service doit contenir entre 2 et 120 caractères.");
  }
  return name;
}

export interface DepartmentRepository {
  list(): Promise<DepartmentSummary[]>;
  findById(id: string): Promise<DepartmentProps | null>;
  findByName(name: string): Promise<DepartmentProps | null>;
  create(data: Omit<DepartmentProps, "id">): Promise<DepartmentProps>;
  update(id: string, data: Omit<DepartmentProps, "id">): Promise<DepartmentProps>;
  delete(id: string): Promise<void>;
}
