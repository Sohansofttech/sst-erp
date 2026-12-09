import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getCommunicationPageData } from "@/lib/services/teacher.service"
import { TeacherCommunicationClient } from "./communication-client"

async function TeacherCommunicationPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getCommunicationPageData(slug).catch(() => null)

  return <TeacherCommunicationClient initialData={initialData} />
}

export default function TeacherCommunicationPage({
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
      <TeacherCommunicationPageContent params={params} />
    </Suspense>
  )
}
