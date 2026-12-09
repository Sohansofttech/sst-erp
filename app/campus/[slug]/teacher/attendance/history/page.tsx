import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getAttendanceHistoryPageData } from "@/lib/services/teacher.service"
import { TeacherAttendanceHistoryClient } from "./attendance-history-client"

async function TeacherAttendanceHistoryPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getAttendanceHistoryPageData(slug).catch(() => null)

  return <TeacherAttendanceHistoryClient initialData={initialData} />
}

export default function TeacherAttendanceHistoryPage({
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
      <TeacherAttendanceHistoryPageContent params={params} />
    </Suspense>
  )
}
