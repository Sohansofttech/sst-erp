import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalShell } from "@/components/layout/PortalLayout";
import { getPortalBrandingProviderKey } from "@/lib/portal-branding";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";

async function ParentAccessGuard({ children }: { children: React.ReactNode }) {
  const auth = await verifyPortalPageAccess("PARENT");
  const initialBranding = auth?.branding ?? null;
  return (
    <PortalBrandingProvider
      key={getPortalBrandingProviderKey(initialBranding)}
      initialBranding={initialBranding}
    >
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
