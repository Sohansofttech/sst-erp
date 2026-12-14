import { Suspense } from "react"
import { connection } from "next/server"
import { getHodDashboardData } from "@/lib/services/teacher.service"
import { HodDashboardClientWrapper } from "./hod-client-wrapper"

async function HodDashboardPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  let initialData = null
  let initialError: string | null = null
  try {
    initialData = await getHodDashboardData(slug)
  } catch (err) {
    initialError = err instanceof Error ? err.message : "Failed to load department dashboard."
  }

  return (
    <HodDashboardClientWrapper
      initialData={initialData}
      initialError={initialError}
    />
  )
}

export default function HodDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <HodDashboardPageContent params={params} />
    </Suspense>
  )
}
