import { requireSchoolPortalPage } from "@/lib/security/portal-page-guard";
import { ParentNoticesPtmClient } from "./notices-client";

export default async function ParentNoticesPtmPage() {
  await requireSchoolPortalPage("PARENT");
  return <ParentNoticesPtmClient />;
}
