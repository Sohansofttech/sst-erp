import { Suspense } from "react";
import { requireTenantPageSession } from "@/lib/security/tenant-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";

async function DashboardSessionGuard({ children }: { children: React.ReactNode }) {
  await requireTenantPageSession(["STUDENT", "PARENT", "GUARDIAN"]);

  return children;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PortalLoadingSkeleton />}>
      <DashboardSessionGuard>{children}</DashboardSessionGuard>
    </Suspense>
  );
}
