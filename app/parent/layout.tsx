import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalShell } from "@/components/layout/PortalLayout";

async function ParentAccessGuard({ children }: { children: React.ReactNode }) {
  await verifyPortalPageAccess("PARENT");
  return <PortalShell portalType="PARENT">{children}</PortalShell>;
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
