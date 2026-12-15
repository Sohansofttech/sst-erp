import { Suspense } from "react"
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
  let initialData = null
  let initialError: string | null = null
  try {
    initialData = await getClassTeacherDashboardData(slug)
  } catch (err) {
    initialError = err instanceof Error ? err.message : "Failed to load homeroom section data."
  }

  return (
    <ClassTeacherDashboardClientWrapper
      initialData={initialData}
      initialError={initialError}
    />
  )
}

export default function ClassTeacherDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <ClassTeacherDashboardPageContent params={params} />
    </Suspense>
  )
}
