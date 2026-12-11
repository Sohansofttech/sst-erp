import { LoadingState } from "@/components/shared/StateViews"

export default function ResultsTrackerLoading() {
  return (
    <LoadingState
      title="Loading Final Results Tracker"
      description="Fetching permitted subject mark registers and moderation status..."
      rows={5}
    />
  )
}
