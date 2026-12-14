"use client"

import type { TeacherDashboardOverview } from "@/lib/services/teacher.service"
import { TeacherDashboardClient } from "./teacher-dashboard-client"

interface TeacherDashboardClientWrapperProps {
  initialOverview: TeacherDashboardOverview | null
  initialError?: string | null
}

export function TeacherDashboardClientWrapper({
  initialOverview,
  initialError = null,
}: TeacherDashboardClientWrapperProps) {
  return (
    <TeacherDashboardClient
      initialOverview={initialOverview}
      initialError={initialError}
    />
  )
}