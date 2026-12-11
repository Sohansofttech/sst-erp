import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getResultsPageData } from "@/lib/services/teacher.service"
import { TeacherResultsClient } from "./results-client"

async function TeacherResultsPageContent({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ entryId?: string }>
}) {
  await connection()
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const initialData = await getResultsPageData(slug).catch(() => null)

  return <TeacherResultsClient initialData={initialData} initialEntryId={sp?.entryId} />
}

export default function TeacherResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ entryId?: string }>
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
      <TeacherResultsPageContent params={params} searchParams={searchParams} />
    </Suspense>
  )
}
