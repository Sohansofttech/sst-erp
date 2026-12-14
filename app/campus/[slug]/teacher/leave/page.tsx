import { Suspense } from "react"
import { connection } from "next/server"
import { getLeavePageData } from "@/lib/services/teacher.service"
import { TeacherLeaveClient } from "./leave-client"

async function TeacherLeavePageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getLeavePageData(slug).catch(() => null)

  return <TeacherLeaveClient initialData={initialData} />
}

export default function TeacherLeavePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <TeacherLeavePageContent params={params} />
    </Suspense>
  )
}
