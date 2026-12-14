import { Suspense } from "react"
import { connection } from "next/server"
import { getHodFacultyLoadPageData } from "@/lib/services/teacher.service"
import { HodFacultyLoadClient } from "./faculty-load-client"

async function HodFacultyLoadPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodFacultyLoadPageData(slug).catch(() => null)

  return <HodFacultyLoadClient initialData={initialData} />
}

export default function HodFacultyLoadPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <HodFacultyLoadPageContent params={params} />
    </Suspense>
  )
}
