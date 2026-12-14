import { Suspense } from "react"
import { connection } from "next/server"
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
    <Suspense fallback={null}>
      <SectionResultsPageContent params={params} searchParams={searchParams} />
    </Suspense>
  )
}
