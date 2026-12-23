import type { Metadata } from "next";
import { Suspense } from "react";
import { PERMISSIONS } from "@/shared/domain/access";
import { requirePermission } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { AuditLog } from "@/ui/admin/audit-log";

export const metadata: Metadata = { title: "Journal d'audit" };

export default function AuditPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const actor = await requirePermission(PERMISSIONS.AUDIT_READ);
  return <AuditLog actions={await container().audit.actions(actor)} />;
}
