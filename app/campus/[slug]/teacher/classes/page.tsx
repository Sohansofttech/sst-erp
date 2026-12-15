import { Suspense } from "react"
import { connection } from "next/server"
import { getClassesPageData } from "@/lib/services/teacher.service"
import { TeacherClassesClient } from "./classes-client"

async function TeacherClassesPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassesPageData(slug).catch(() => null)

  return <TeacherClassesClient initialData={initialData} />
}

export default function TeacherClassesPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <TeacherClassesPageContent params={params} />
    </Suspense>
  )
}
