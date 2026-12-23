import type { Metadata } from "next";
import { Suspense } from "react";
import { PERMISSIONS } from "@/shared/domain/access";
import { requirePermission } from "@/server/auth";
import { container } from "@/container";
import { PageSkeleton } from "@/ui/components/common";
import { SecuritySettings } from "@/ui/admin/security-settings";

export const metadata: Metadata = { title: "Sécurité" };

export default function SecurityPage() {
  return (
    <div className="px-4 md:px-6 lg:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  return <SecuritySettings initial={await container().settings.get()} />;
}
