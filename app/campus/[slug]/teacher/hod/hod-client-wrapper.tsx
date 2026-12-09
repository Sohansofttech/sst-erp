"use client"

import { Suspense } from "react"
import dynamic from "next/dynamic"
import { LoadingState } from "@/components/shared/StateViews"

const HodDashboardClientDynamic = dynamic(
  () => import("./hod-client").then((mod) => mod.HodDashboardClient),
  { ssr: false, loading: () => <LoadingState title="Loading Department" description="Preparing department data..." /> }
)

interface HodDashboardClientWrapperProps {
  initialData: any
}

export function HodDashboardClientWrapper({ initialData }: HodDashboardClientWrapperProps) {
  return (
    <Suspense fallback={<LoadingState title="Loading Department" description="Preparing department data..." />}>
      <HodDashboardClientDynamic initialData={initialData} />
    </Suspense>
  )
}