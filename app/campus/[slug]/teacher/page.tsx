import { Suspense } from "react"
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
  let initialOverview = null
  let initialError: string | null = null
  try {
    initialOverview = await getTeacherDashboardOverview(slug)
  } catch (err) {
    initialError = err instanceof Error ? err.message : "Failed to load teacher dashboard."
  }

  return (
    <TeacherDashboardClientWrapper
      initialOverview={initialOverview}
      initialError={initialError}
    />
  )
}

export default function TeacherDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <TeacherDashboardPageContent params={params} />
    </Suspense>
  )
}
