import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getClassTeacherNoticesPageData } from "@/lib/services/teacher.service"
import { ParentNoticesClient } from "./notices-client"

async function ParentNoticesPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassTeacherNoticesPageData(slug).catch(() => null)

  return <ParentNoticesClient initialData={initialData} />
}

export default function ParentNoticesPage({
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
      <ParentNoticesPageContent params={params} />
    </Suspense>
  )
}
