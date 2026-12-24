import { requireSchoolTeacherPage } from "@/lib/security/portal-page-guard";

export default async function TeacherLibraryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  await requireSchoolTeacherPage(slug, { blockedForAllRolesInSchool: true });
  return null;
}
