import { Suspense } from "react"
import { connection } from "next/server"
import { getClassTeacherDefaultersPageData } from "@/lib/services/teacher.service"
import { AttendanceDefaultersClient } from "./defaulters-client"

async function AttendanceDefaultersPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getClassTeacherDefaultersPageData(slug).catch(() => null)

  return <AttendanceDefaultersClient initialData={initialData} />
}

export default function AttendanceDefaultersPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <AttendanceDefaultersPageContent params={params} />
    </Suspense>
  )
}
