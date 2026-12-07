import { getTeacherDashboardOverview } from "@/lib/services/teacher.service"
import { TeacherDashboardClient } from "./teacher-dashboard-client"

export default async function TeacherDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const initialOverview = await getTeacherDashboardOverview(slug).catch(() => null)

  return <TeacherDashboardClient initialOverview={initialOverview} />
}
