import { requireSchoolTeacherPage } from "@/lib/security/portal-page-guard";
import { MemberLibraryPortal } from "@/components/library/MemberLibraryPortal";

export default async function TeacherLibraryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  await requireSchoolTeacherPage(slug);
  return <MemberLibraryPortal portalLabel="Faculty Library Portal" />;
}
