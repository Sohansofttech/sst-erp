import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getAttendancePageData } from "@/lib/services/teacher.service"
import { TeacherAttendanceClient } from "./attendance-client"

async function TeacherAttendancePageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getAttendancePageData(slug).catch(() => null)

  return <TeacherAttendanceClient initialData={initialData} />
}

export default function TeacherAttendancePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense
      fallback={
        <LoadingState
          title="Loading Attendance"
          description="Preparing attendance data..."
        />
      }
    >
      <TeacherAttendancePageContent params={params} />
    </Suspense>
  )
}
