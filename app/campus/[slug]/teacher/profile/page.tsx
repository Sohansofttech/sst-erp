import { Suspense } from "react"
import { connection } from "next/server"
import { LoadingState } from "@/components/shared/StateViews"
import { getProfilePageData } from "@/lib/services/teacher.service"
import { TeacherProfileClient } from "./profile-client"

async function TeacherProfilePageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getProfilePageData(slug).catch(() => null)

  return <TeacherProfileClient initialData={initialData} />
}

export default function TeacherProfilePage({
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
      <TeacherProfilePageContent params={params} />
    </Suspense>
  )
}
