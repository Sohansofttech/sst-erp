"use client"

import {
  HodDashboardClient,
  type HodDashboardInitialData,
} from "./hod-client"

interface HodDashboardClientWrapperProps {
  initialData: HodDashboardInitialData | null
  initialError?: string | null
}

export function HodDashboardClientWrapper({
  initialData,
  initialError = null,
}: HodDashboardClientWrapperProps) {
  return (
    <HodDashboardClient
      initialData={initialData}
      initialError={initialError}
    />
  )
}