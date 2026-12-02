import { Suspense } from "react";
import { connection } from "next/server";
import { requireTenantPageSession } from "@/lib/security/tenant-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";

async function DashboardRequestBoundary({ children }: { children: React.ReactNode }) {
  await connection();
  await requireTenantPageSession(["STUDENT", "PARENT", "GUARDIAN"]);
  return (
    <PortalBrandingProvider initialBranding={null}>
      {children}
    </PortalBrandingProvider>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PortalLoadingSkeleton />}>
      <DashboardRequestBoundary>{children}</DashboardRequestBoundary>
    </Suspense>
  );
}
