import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getSectionResultsWorkspaceData } from "@/lib/services/teacher.service"
import { SectionResultsClient } from "./section-results-client"

async function SectionResultsPageContent({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ examScheduleId?: string }>
}) {
  await connection()
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const initialData = await getSectionResultsWorkspaceData(slug, sp?.examScheduleId).catch(
    () => null
  )

  return <SectionResultsClient initialData={initialData} />
}

export default function SectionResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ examScheduleId?: string }>
}) {
  return (
    <Suspense
      fallback={
        <LoadingState
          title="Compiling Section Results & Report Cards"
          description="Aggregating subject-wise marks, attendance percentages, standing tags, and approval history..."
          rows={5}
        />
      }
    >
      <SectionResultsPageContent params={params} searchParams={searchParams} />
    </Suspense>
  )
}
