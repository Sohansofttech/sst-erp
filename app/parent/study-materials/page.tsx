import { requireSchoolPortalPage } from "@/lib/security/portal-page-guard";
import { ParentStudyMaterialsClient } from "./study-materials-client";

export default async function ParentStudyMaterialsPage() {
  await requireSchoolPortalPage("PARENT");
  return <ParentStudyMaterialsClient />;
}
