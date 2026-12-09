import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getTimetablePageData } from "@/lib/services/teacher.service"
import { TeacherTimetableClient } from "./timetable-client"

async function TeacherTimetablePageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getTimetablePageData(slug).catch(() => null)

  return <TeacherTimetableClient initialData={initialData} />
}

export default function TeacherTimetablePage({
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
      <TeacherTimetablePageContent params={params} />
    </Suspense>
  )
}
