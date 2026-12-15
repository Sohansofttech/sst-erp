import { Suspense } from "react"
import { connection } from "next/server"
import { getHodSectionResultApprovalsPageData } from "@/lib/services/teacher.service"
import { HodResultApprovalsClient } from "./result-approvals-client"

async function HodResultApprovalsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodSectionResultApprovalsPageData(slug).catch(() => null)

  return <HodResultApprovalsClient initialData={initialData} />
}

export default function HodResultApprovalsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return (
    <Suspense fallback={null}>
      <HodResultApprovalsPageContent params={params} />
    </Suspense>
  )
}
