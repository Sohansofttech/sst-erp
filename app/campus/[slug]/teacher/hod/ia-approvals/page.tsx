import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getHodIaApprovalsPageData } from "@/lib/services/teacher.service"
import { HodIaApprovalsClient } from "./ia-approvals-client"

async function HodIaApprovalsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodIaApprovalsPageData(slug).catch(() => null)

  return <HodIaApprovalsClient initialData={initialData} />
}

export default function HodIaApprovalsPage({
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
      <HodIaApprovalsPageContent params={params} />
    </Suspense>
  )
}
