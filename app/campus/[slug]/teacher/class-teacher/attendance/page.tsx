import { Suspense } from "react"
import { connection } from "next/server"
import { getClassTeacherDailyAttendanceReport } from "@/lib/services/teacher.service"
import { SectionFullDayAttendanceClient } from "./section-attendance-client"

async function SectionFullDayAttendanceContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  let initialReport = null
  let initialError: string | null = null
  try {
    initialReport = await getClassTeacherDailyAttendanceReport(undefined, slug)
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Failed to load full-day attendance report."
  }

  return (
    <SectionFullDayAttendanceClient
      initialReport={initialReport}
      initialError={initialError}
    />
  )
}

export default function SectionFullDayAttendancePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <SectionFullDayAttendanceContent params={params} />
    </Suspense>
  )
}
