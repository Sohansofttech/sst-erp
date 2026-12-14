import { Suspense } from "react"
import { connection } from "next/server"
import { getDutiesPageData } from "@/lib/services/teacher.service"
import { CampusDutiesClient } from "./duties-client"

async function CampusDutiesPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getDutiesPageData(slug).catch(() => null)

  return <CampusDutiesClient initialData={initialData} />
}

export default function CampusDutiesPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <CampusDutiesPageContent params={params} />
    </Suspense>
  )
}
