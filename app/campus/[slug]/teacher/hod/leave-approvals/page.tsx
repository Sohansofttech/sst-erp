import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getHodLeavePageData } from "@/lib/services/teacher.service"
import { HodFacultyLeaveApprovalsClient } from "./leave-approvals-client"

async function HodFacultyLeaveApprovalsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodLeavePageData(slug).catch(() => null)

  return <HodFacultyLeaveApprovalsClient initialData={initialData} />
}

export default function HodFacultyLeaveApprovalsPage({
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
      <HodFacultyLeaveApprovalsPageContent params={params} />
    </Suspense>
  )
}
