"use client"

import { Suspense } from "react"
import dynamic from "next/dynamic"
import { LoadingState } from "@/components/shared/StateViews"

const TeacherDashboardClientDynamic = dynamic(
  () => import("./teacher-dashboard-client").then((mod) => mod.TeacherDashboardClient),
  { ssr: false, loading: () => <LoadingState title="Loading Dashboard" description="Preparing your workspace..." /> }
)

interface TeacherDashboardClientWrapperProps {
  initialOverview: any
}

export function TeacherDashboardClientWrapper({ initialOverview }: TeacherDashboardClientWrapperProps) {
  return (
    <Suspense fallback={<LoadingState title="Loading Dashboard" description="Preparing your workspace..." />}>
      <TeacherDashboardClientDynamic initialOverview={initialOverview} />
    </Suspense>
  )
}