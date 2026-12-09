import { connection } from "next/server"
import { getTeacherDashboardOverview } from "@/lib/services/teacher.service"
import { TeacherDashboardClientWrapper } from "./teacher-dashboard-client-wrapper"

async function TeacherDashboardPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialOverview = await getTeacherDashboardOverview(slug).catch(() => null)

  return <TeacherDashboardClientWrapper initialOverview={initialOverview} />
}

export default function TeacherDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return <TeacherDashboardPageContent params={params} />
}
