import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getLogBookPageData } from "@/lib/services/teacher.service"
import { TeacherLogBookClient } from "./logbook-client"

async function TeacherLogBookPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getLogBookPageData(slug).catch(() => null)

  return <TeacherLogBookClient initialData={initialData} />
}

export default function TeacherLogBookPage({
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
      <TeacherLogBookPageContent params={params} />
    </Suspense>
  )
}
