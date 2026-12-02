import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalShell } from "@/components/layout/PortalLayout";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";

async function ParentAccessGuard({ children }: { children: React.ReactNode }) {
  await verifyPortalPageAccess("PARENT");
  return (
    <PortalBrandingProvider initialBranding={null}>
      <PortalShell portalType="PARENT">{children}</PortalShell>
    </PortalBrandingProvider>
  );
}

export default function ParentPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<PortalLoadingSkeleton />}>
      <ParentAccessGuard>{children}</ParentAccessGuard>
    </Suspense>
  );
}
