import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getLmsPageData } from "@/lib/services/teacher.service"
import { TeacherLMSClient } from "./lms-client"

async function TeacherLMSPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getLmsPageData(slug).catch(() => null)

  return <TeacherLMSClient initialData={initialData} />
}

export default function TeacherLMSPage({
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
      <TeacherLMSPageContent params={params} />
    </Suspense>
  )
}
