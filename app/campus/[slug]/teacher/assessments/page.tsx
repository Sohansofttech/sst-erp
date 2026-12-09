import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getAssessmentsPageData } from "@/lib/services/teacher.service"
import { TeacherAssessmentsClient } from "./assessments-client"

async function TeacherAssessmentsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getAssessmentsPageData(slug).catch(() => null)

  return <TeacherAssessmentsClient initialData={initialData} />
}

export default function TeacherAssessmentsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense
      fallback={
        <LoadingState
          title="Loading Workspace"
          description="Preparing your classes, schedules, and academic data..."
        />
      }
    >
      <TeacherAssessmentsPageContent params={params} />
    </Suspense>
  )
}
