import { requireSchoolTeacherPage } from "@/lib/security/portal-page-guard";
import { TeacherWelfareClient } from "./teacher-welfare-client";

export default async function TeacherWelfarePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  await requireSchoolTeacherPage(slug, { allowedRoles: ["class_teacher"] });
  return <TeacherWelfareClient />;
}
