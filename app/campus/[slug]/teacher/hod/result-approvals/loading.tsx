import { LoadingState } from "@/components/shared/StateViews"

export default function HodResultApprovalsLoading() {
  return (
    <LoadingState
      title="Loading Section Result Approvals"
      description="Fetching compiled section marksheets, Class Teacher remarks, and publication status..."
      rows={4}
    />
  )
}
