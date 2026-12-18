import { requireSchoolPortalPage } from "@/lib/security/portal-page-guard";
import { ParentHomeworkClient } from "./homework-client";

export default async function ParentHomeworkPage() {
  await requireSchoolPortalPage("PARENT");
  return <ParentHomeworkClient />;
}
