import type { Metadata } from "next";
import { Suspense } from "react";
import { can, PERMISSIONS, ROLE_CODES, ROLE_LABELS } from "@/shared/domain/access";
import { requirePermission } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { UsersAdmin } from "@/ui/admin/users-admin";

export const metadata: Metadata = { title: "Utilisateurs" };

export default function UsersAdminPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const actor = await requirePermission(PERMISSIONS.USERS_MANAGE);
  const departments = (await container().departments.list()).map((d) => ({ value: d.id, label: d.name }));
  return (
    <UsersAdmin
      roles={ROLE_CODES.map((code) => ({ value: code, label: ROLE_LABELS[code] }))}
      departments={departments}
      canManageAdmins={can(actor, PERMISSIONS.ADMINS_MANAGE)}
    />
  );
}
