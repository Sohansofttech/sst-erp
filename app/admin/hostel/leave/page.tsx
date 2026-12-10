import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { getHostelLeaveRequests, getHostelBlocks } from "@/lib/services/institution-admin.service";
import LeaveContent from "./LeaveContent";

async function getLeaveData() {
  const auth = await verifyAdminPageAccess();
  if (!auth) {
    throw new Error("Authentication required");
  }
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) {
    throw new Error("Institution not found");
  }

  const [blocks, leaveRequestsResult] = await Promise.all([
    getHostelBlocks(institutionId),
    getHostelLeaveRequests(institutionId, { status: "PENDING" }),
  ]);

  const contentAuth = {
    userId: auth.userId,
    role: auth.role,
    institutionId,
    fullName: auth.fullName,
    email: auth.email,
    institutionName: auth.institutionName || auth.branding?.displayName || "",
  };

  const leaveRequests = leaveRequestsResult.requests.map((r: any) => {
    const dep = new Date(r.departureDate);
    const ret = new Date(r.returnDate);
    const totalDays = Math.max(1, Math.ceil((ret.getTime() - dep.getTime()) / (1000 * 60 * 60 * 24)));
    return {
      id: r.id,
      studentId: r.studentId,
      student: {
        id: r.student?.id || r.studentId,
        fullName: r.student?.fullName || "Unknown Student",
        studentId: r.student?.rollNumber || r.student?.admissionNumber || r.studentId,
      },
      leaveType: r.leaveType,
      startDate: r.departureDate,
      endDate: r.returnDate,
      totalDays,
      reason: r.purpose,
      destination: r.destination ?? undefined,
      contactPhone: r.emergencyContact ?? undefined,
      status: r.status,
      submittedAt: r.createdAt,
      reviewedAt: r.approvalRequest?.reviewedAt ?? undefined,
      reviewNotes: r.approvalRequest?.adminRemarks ?? undefined,
    };
  });

  return { auth: contentAuth, blocks, leaveRequests };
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