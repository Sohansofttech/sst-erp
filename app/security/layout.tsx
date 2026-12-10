import { Suspense } from "react";
import { verifySecurityPageAccess } from "@/lib/security/security-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalShell } from "@/components/layout/PortalLayout";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";
import { getPortalBrandingProviderKey } from "@/lib/portal-branding";

async function SecurityAccessGuard({ children }: { children: React.ReactNode }) {
  const auth = await verifySecurityPageAccess();
  const initialBranding = auth?.branding ?? null;
  return (
    <PortalBrandingProvider
      key={getPortalBrandingProviderKey(initialBranding)}
      initialBranding={initialBranding}
    >
      <PortalShell portalType="SECURITY">{children}</PortalShell>
    </PortalBrandingProvider>
  );
}

export default function SecurityPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<PortalLoadingSkeleton />}>
      <SecurityAccessGuard>{children}</SecurityAccessGuard>
    </Suspense>
  );
}
