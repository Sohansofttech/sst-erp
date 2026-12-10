import { LoadingState } from "@/components/shared/StateViews"

export default function SectionResultsLoading() {
  return (
    <LoadingState
      title="Compiling Section Results & Report Cards"
      description="Aggregating subject-wise marks, attendance percentages, standing tags, and approval history..."
      rows={5}
    />
  )
}
