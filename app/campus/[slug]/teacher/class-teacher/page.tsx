import { connection } from "next/server"
import { getClassTeacherDashboardData } from "@/lib/services/teacher.service"
import { ClassTeacherDashboardClientWrapper } from "./class-teacher-client-wrapper"

async function ClassTeacherDashboardPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassTeacherDashboardData(slug).catch(() => null)

  return <ClassTeacherDashboardClientWrapper initialData={initialData} />
}

export default function ClassTeacherDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return <ClassTeacherDashboardPageContent params={params} />
}
