import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getHodFacultyLoadPageData } from "@/lib/services/teacher.service"
import { HodFacultyLoadClient } from "./faculty-load-client"

async function HodFacultyLoadPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodFacultyLoadPageData(slug).catch(() => null)

  return <HodFacultyLoadClient initialData={initialData} />
}

export default function HodFacultyLoadPage({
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
      <HodFacultyLoadPageContent params={params} />
    </Suspense>
  )
}
