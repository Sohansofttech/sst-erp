import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getClassTeacherLeavesPageData } from "@/lib/services/teacher.service"
import { StudentLeaveApprovalsClient } from "./leave-approvals-client"

async function StudentLeaveApprovalsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassTeacherLeavesPageData(slug).catch(() => null)

  return <StudentLeaveApprovalsClient initialData={initialData} />
}

export default function StudentLeaveApprovalsPage({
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
      <StudentLeaveApprovalsPageContent params={params} />
    </Suspense>
  )
}
