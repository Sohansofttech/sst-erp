import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalShell } from "@/components/layout/PortalLayout";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";

async function StudentAccessGuard({ children }: { children: React.ReactNode }) {
  await verifyPortalPageAccess("STUDENT");
  return (
    <PortalBrandingProvider initialBranding={null}>
      <PortalShell portalType="STUDENT">{children}</PortalShell>
    </PortalBrandingProvider>
  );
}

export default function StudentPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<PortalLoadingSkeleton />}>
      <StudentAccessGuard>{children}</StudentAccessGuard>
    </Suspense>
  );
}
