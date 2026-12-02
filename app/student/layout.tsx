import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { PortalShell } from "@/components/layout/PortalLayout";

async function StudentAccessGuard({ children }: { children: React.ReactNode }) {
  await verifyPortalPageAccess("STUDENT");
  return <PortalShell portalType="STUDENT">{children}</PortalShell>;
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
