import { verifyPortalPageAccess } from "@/lib/security/portal-page-guard";
import { StudentCertificatesClient } from "./certificates-client";

export default async function StudentCertificatesPage() {
  await verifyPortalPageAccess("STUDENT");
  return <StudentCertificatesClient />;
}
