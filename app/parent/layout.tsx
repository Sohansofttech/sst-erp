import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";
import { resolvePortalBrandingSnapshot } from "@/lib/services/portal-branding.service";

async function ParentAccessGuard({ children }: { children: React.ReactNode }) {
  const session = await verifyPortalPageAccess("PARENT");
  const initialBranding = session
    ? await resolvePortalBrandingSnapshot({ ...session, institutionName: "" })
    : null;
  return (
    <PortalBrandingProvider initialBranding={initialBranding}>
      {children}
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
