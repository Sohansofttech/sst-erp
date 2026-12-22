import { requireSchoolPortalPage } from "@/lib/security/portal-page-guard";
import { ParentExaminationsClient } from "./examinations-client";

export default async function ParentExaminationsPage() {
  await requireSchoolPortalPage("PARENT");
  return <ParentExaminationsClient />;
}
