import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";

async function ParentAccessGuard({ children }: { children: React.ReactNode }) {
  await verifyPortalPageAccess("PARENT");
  return <>{children}</>;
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
