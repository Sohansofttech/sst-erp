import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getClassTeacherStudentsPageData } from "@/lib/services/teacher.service"
import { AttendanceDefaultersClient } from "./defaulters-client"

async function AttendanceDefaultersPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassTeacherStudentsPageData(slug).catch(() => null)

  return <AttendanceDefaultersClient initialData={initialData} />
}

export default function AttendanceDefaultersPage({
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
      <AttendanceDefaultersPageContent params={params} />
    </Suspense>
  )
}
