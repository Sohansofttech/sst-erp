"use client"

import {
  ClassTeacherDashboardClient,
  type ClassTeacherDashboardInitialData,
} from "./class-teacher-client"

interface ClassTeacherDashboardClientWrapperProps {
  initialData: ClassTeacherDashboardInitialData | null
  initialError?: string | null
}

export function ClassTeacherDashboardClientWrapper({
  initialData,
  initialError = null,
}: ClassTeacherDashboardClientWrapperProps) {
  return (
    <ClassTeacherDashboardClient
      initialData={initialData}
      initialError={initialError}
    />
  )
}