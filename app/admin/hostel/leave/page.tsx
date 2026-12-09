import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getHostelLeaveRequests, getHostelBlocks } from "@/lib/services/institution-admin.service";
import LeaveContent from "./LeaveContent";

async function getLeaveData() {
  const auth = await verifyAdminPageAccess({ requiredPermission: PERMISSIONS.HOSTEL_LEAVE_READ });
  const institutionId = auth.institutionId;

  const [blocks, leaveRequests] = await Promise.all([
    getHostelBlocks(institutionId),
    getHostelLeaveRequests(institutionId, { status: "PENDING" }),
  ]);

  return { auth, blocks, leaveRequests };
}

export default async function LeavePage() {
  const data = await getLeaveData();

  return (
    <Suspense fallback={<LeaveSkeleton />}>
      <LeaveContent {...data} />
    </Suspense>
  );
}

function LeaveSkeleton() {
  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading leave requests...</p>
        </div>
      </div>
    </div>
  );
}