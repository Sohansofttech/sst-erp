import { LoadingState } from "@/components/shared/StateViews"

export default function ClassTeacherLoading() {
  return (
    <LoadingState
      title="Loading Homeroom Workspace"
      description="Loading section roster, attendance alerts, and approvals..."
    />
  )
}
