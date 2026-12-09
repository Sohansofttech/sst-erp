import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getHodFacultyAttendancePageData } from "@/lib/services/teacher.service"
import { HodFacultyAttendanceClient } from "./faculty-attendance-client"

async function HodFacultyAttendancePageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodFacultyAttendancePageData(slug).catch(() => null)

  return <HodFacultyAttendanceClient initialData={initialData} />
}

export default function HodFacultyAttendancePage({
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
      <HodFacultyAttendancePageContent params={params} />
    </Suspense>
  )
}
