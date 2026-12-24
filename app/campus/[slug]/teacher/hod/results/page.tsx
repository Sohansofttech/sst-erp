import { Suspense } from "react"
import { connection } from "next/server"
import { getHodResultsModerationPageData } from "@/lib/services/teacher.service"
import { HodResultsClient } from "./hod-results-client"

async function HodResultsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodResultsModerationPageData(slug).catch(() => null)

  return <HodResultsClient initialData={initialData} />
}

export default function HodResultsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <HodResultsPageContent params={params} />
    </Suspense>
  )
}
