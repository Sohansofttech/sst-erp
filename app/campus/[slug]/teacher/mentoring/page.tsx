import { Suspense } from "react"
import { connection } from "next/server"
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
    <Suspense fallback={null}>
      <TeacherMentoringPageContent params={params} />
    </Suspense>
  )
}
