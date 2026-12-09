import { connection } from "next/server"
import { getHodDashboardData } from "@/lib/services/teacher.service"
import { HodDashboardClientWrapper } from "./hod-client-wrapper"

async function HodDashboardPageContent({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await connection()
  const { slug } = await params
  const initialData = await getHodDashboardData(slug).catch(() => null)

  return <HodDashboardClientWrapper initialData={initialData} />
}

export default function HodDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  return <HodDashboardPageContent params={params} />
}
