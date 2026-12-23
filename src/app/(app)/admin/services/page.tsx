import type { Metadata } from "next";
import { Suspense } from "react";
import { fullName, PERMISSIONS } from "@/shared/domain/access";
import { requirePermission } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { DepartmentsAdmin } from "@/ui/admin/departments-admin";
import { UserPermissions } from "@/ui/admin/user-permissions";

export const metadata: Metadata = { title: "Services et rôles" };

export default function DepartmentsPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const actor = await requirePermission(PERMISSIONS.DEPARTMENTS_MANAGE);
  const c = container();
  const [departments, users, matrix] = await Promise.all([c.departments.list(), c.userAdmin.directory(actor), c.userAdmin.roleMatrix(actor)]);
  return <DepartmentsAdmin departments={departments} managers={users.map((u) => ({ id: u.id, name: fullName(u) }))} matrix={matrix} />;
}
