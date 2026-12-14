import { Suspense } from "react"
import { connection } from "next/server"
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
    <Suspense fallback={null}>
      <TeacherTimetablePageContent params={params} />
    </Suspense>
  )
}
