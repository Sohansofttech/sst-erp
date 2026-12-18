import { requireSchoolPortalPage } from "@/lib/security/portal-page-guard";
import { StudentCertificatesClient } from "./certificates-client";

export default async function StudentCertificatesPage() {
  await requireSchoolPortalPage("STUDENT");
  return <StudentCertificatesClient />;
}
