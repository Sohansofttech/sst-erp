import { requireSchoolPortalPage } from "@/lib/security/portal-page-guard";
import { MemberLibraryPortal } from "@/components/library/MemberLibraryPortal";

export default async function StudentLibraryPage() {
  await requireSchoolPortalPage("STUDENT");
  return <MemberLibraryPortal portalLabel="Student Library Portal" />;
}
