import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getHodFacultyLoadPageData } from "@/lib/services/teacher.service"
import { HodAnalyticsClient } from "./analytics-client"

async function HodAnalyticsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodFacultyLoadPageData(slug).catch(() => null)

  return <HodAnalyticsClient initialData={initialData} />
}

export default function HodAnalyticsPage({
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
      <HodAnalyticsPageContent params={params} />
    </Suspense>
  )
}
