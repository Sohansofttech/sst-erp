import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalShell } from "@/components/layout/PortalLayout";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";
import { getPortalBrandingProviderKey } from "@/lib/portal-branding";

async function StudentAccessGuard({ children }: { children: React.ReactNode }) {
  const auth = await verifyPortalPageAccess("STUDENT");
  const initialBranding = auth?.branding ?? null;
  return (
    <PortalBrandingProvider
      key={getPortalBrandingProviderKey(initialBranding)}
      initialBranding={initialBranding}
    >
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
