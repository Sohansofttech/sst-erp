import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getClassTeacherStudentsPageData } from "@/lib/services/teacher.service"
import { SectionRecommendationsClient } from "./recommendations-client"

async function SectionRecommendationsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassTeacherStudentsPageData(slug).catch(() => null)

  return <SectionRecommendationsClient initialData={initialData} />
}

export default function SectionRecommendationsPage({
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
      <SectionRecommendationsPageContent params={params} />
    </Suspense>
  )
}
