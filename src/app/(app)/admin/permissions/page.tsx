import type { Metadata } from "next";
import { Suspense } from "react";
import { can, fullName, PERMISSIONS } from "@/shared/domain/access";
import { requirePermission } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { UserPermissions } from "@/ui/admin/user-permissions";

export const metadata: Metadata = { title: "Permissions" };

export default function PermissionsPage() {
  return (
    <div className="px-4 pb-6 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const actor = await requirePermission(PERMISSIONS.PERMISSIONS_MANAGE);
  const c = container();
  const [users, matrix, assignments] = await Promise.all([c.userAdmin.directory(actor), c.userAdmin.roleMatrix(actor), c.userAdmin.permissionAssignments(actor)]);
  return (
    <UserPermissions
      matrix={matrix}
      users={users.map((u) => ({ id: u.id, name: fullName(u), avatarColor: u.avatarColor, avatarUrl: u.avatarUrl, roles: u.roles }))}
      assignments={assignments}
      viewer={{ id: actor.id, permissions: actor.permissions, canManageAdmins: can(actor, PERMISSIONS.ADMINS_MANAGE) }}
    />
  );
}
