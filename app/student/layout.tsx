import { Suspense } from "react";
import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";

async function StudentAccessGuard({ children }: { children: React.ReactNode }) {
  await verifyPortalPageAccess("STUDENT");
  return <>{children}</>;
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
