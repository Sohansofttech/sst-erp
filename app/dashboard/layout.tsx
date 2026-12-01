import { Suspense } from "react";
import { connection } from "next/server";
import { requireTenantPageSession } from "@/lib/security/tenant-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";
import { resolvePortalBrandingSnapshot } from "@/lib/services/portal-branding.service";

async function DashboardRequestBoundary({ children }: { children: React.ReactNode }) {
  await connection();
  const session = await requireTenantPageSession(["STUDENT", "PARENT", "GUARDIAN"]);
  const initialBranding = await resolvePortalBrandingSnapshot({
    userId: session.userId,
    email: session.email || "",
    role: session.role,
    fullName: session.fullName || "",
    institutionId: session.institutionId,
    institutionName: session.institutionName || "",
    institutionCode: session.institutionCode,
    institutionSlug: session.institutionSlug,
    permissions: session.permissions,
  });
  return (
    <PortalBrandingProvider initialBranding={initialBranding}>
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
