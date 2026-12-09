import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getMentoringPageData } from "@/lib/services/teacher.service"
import { TeacherMentoringClient } from "./mentoring-client"

async function TeacherMentoringPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getMentoringPageData(slug).catch(() => null)

  return <TeacherMentoringClient initialData={initialData} />
}

export default function TeacherMentoringPage({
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
      <TeacherMentoringPageContent params={params} />
    </Suspense>
  )
}
