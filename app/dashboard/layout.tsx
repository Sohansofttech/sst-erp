import { Suspense } from "react";
import { connection } from "next/server";
import { requireTenantPageSession } from "@/lib/security/tenant-page-guard";

async function DashboardRequestBoundary({ children }: { children: React.ReactNode }) {
  await connection();
  await requireTenantPageSession(["STUDENT", "PARENT", "GUARDIAN"]);
  return <>{children}</>;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <DashboardRequestBoundary>{children}</DashboardRequestBoundary>
    </Suspense>
  );
}
