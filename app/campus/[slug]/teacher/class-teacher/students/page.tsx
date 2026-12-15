import { Suspense } from "react"
import { connection } from "next/server"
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
    <Suspense fallback={null}>
      <SectionStudentsPageContent params={params} />
    </Suspense>
  )
}
