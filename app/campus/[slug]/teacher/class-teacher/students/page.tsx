import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getClassTeacherStudentsPageData } from "@/lib/services/teacher.service"
import { SectionStudentsClient } from "./students-client"

async function SectionStudentsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassTeacherStudentsPageData(slug).catch(() => null)

  return <SectionStudentsClient initialData={initialData} />
}

export default function SectionStudentsPage({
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
      <SectionStudentsPageContent params={params} />
    </Suspense>
  )
}
