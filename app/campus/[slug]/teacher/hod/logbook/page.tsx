import { Suspense } from "react"
import { connection } from "next/server"
import { getHodLogBookPageData } from "@/lib/services/teacher.service"
import { HodLogBookClient } from "./hod-logbook-client"

async function HodLogBookPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodLogBookPageData(slug).catch(() => null)

  return <HodLogBookClient initialData={initialData} />
}

export default function HodLogBookPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <HodLogBookPageContent params={params} />
    </Suspense>
  )
}
