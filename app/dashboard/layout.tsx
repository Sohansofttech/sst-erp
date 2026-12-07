import { Suspense } from "react";
import { connection } from "next/server";
import { requireTenantPageSession } from "@/lib/security/tenant-page-guard";
import { resolveServerPortalBranding } from "@/lib/security/portal-page-guard";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { getPortalBrandingProviderKey } from "@/lib/portal-branding";
import { PortalBrandingProvider } from "@/components/layout/PortalBrandingProvider";

async function DashboardRequestBoundary({ children }: { children: React.ReactNode }) {
  await connection();
  const session = await requireTenantPageSession(["STUDENT", "PARENT", "GUARDIAN"]);
  const sessionClaims = session as typeof session & {
    jti?: string;
    iat?: number;
    exp?: number;
  };
  const initialBranding = await resolveServerPortalBranding({
    userId: session.userId,
    fullName: session.fullName || "",
    email: session.email || "",
    role: session.role,
    institutionId: session.institutionId,
    fallbackName: session.institutionName,
    jti: sessionClaims.jti,
    iat: sessionClaims.iat,
    exp: sessionClaims.exp,
  });
  return (
    <PortalBrandingProvider
      key={getPortalBrandingProviderKey(initialBranding)}
      initialBranding={initialBranding}
    >
      {children}
    </PortalBrandingProvider>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PortalLoadingSkeleton />}>
      <DashboardRequestBoundary>{children}</DashboardRequestBoundary>
    </Suspense>
  );
}
