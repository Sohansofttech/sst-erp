import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getQuizzesPageData } from "@/lib/services/teacher.service"
import { TeacherQuizzesClient } from "./quizzes-client"

async function TeacherQuizzesPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getQuizzesPageData(slug).catch(() => null)

  return <TeacherQuizzesClient initialData={initialData} />
}

export default function TeacherQuizzesPage({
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
      <TeacherQuizzesPageContent params={params} />
    </Suspense>
  )
}
