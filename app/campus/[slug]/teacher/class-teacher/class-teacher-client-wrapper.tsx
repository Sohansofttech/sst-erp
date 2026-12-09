"use client"

import { Suspense } from "react"
import dynamic from "next/dynamic"
import { LoadingState } from "@/components/shared/StateViews"

const ClassTeacherDashboardClientDynamic = dynamic(
  () => import("./class-teacher-client").then((mod) => mod.ClassTeacherDashboardClient),
  { ssr: false, loading: () => <LoadingState title="Loading Homeroom" description="Preparing your class data..." /> }
)

interface ClassTeacherDashboardClientWrapperProps {
  initialData: any
}

export function ClassTeacherDashboardClientWrapper({ initialData }: ClassTeacherDashboardClientWrapperProps) {
  return (
    <Suspense fallback={<LoadingState title="Loading Homeroom" description="Preparing your class data..." />}>
      <ClassTeacherDashboardClientDynamic initialData={initialData} />
    </Suspense>
  )
}