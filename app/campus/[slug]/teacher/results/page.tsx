import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getResultsPageData } from "@/lib/services/teacher.service"
import { TeacherResultsClient } from "./results-client"

async function TeacherResultsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getResultsPageData(slug).catch(() => null)

  return <TeacherResultsClient initialData={initialData} />
}

export default function TeacherResultsPage({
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
      <TeacherResultsPageContent params={params} />
    </Suspense>
  )
}
