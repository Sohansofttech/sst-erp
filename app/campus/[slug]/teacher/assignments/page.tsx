import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getAssignmentsPageData } from "@/lib/services/teacher.service"
import { TeacherAssignmentsClient } from "./assignments-client"

async function TeacherAssignmentsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getAssignmentsPageData(slug).catch(() => null)

  return <TeacherAssignmentsClient initialData={initialData} />
}

export default function TeacherAssignmentsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense
      fallback={
        <LoadingState
          title="Loading Assignments"
          description="Preparing your assignments..."
        />
      }
    >
      <TeacherAssignmentsPageContent params={params} />
    </Suspense>
  )
}
