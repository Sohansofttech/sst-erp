import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { detectHostelSchemaCapabilities, getHostelLeaveRequests, getHostelBlocks } from "@/lib/services/institution-admin.service";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";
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
  const wardenUserId = getScopedWardenUserId(auth.role, auth.userId);

  const [caps, blocks, leaveRequestsResult] = await Promise.all([
    detectHostelSchemaCapabilities(),
    getHostelBlocks(institutionId, wardenUserId),
    getHostelLeaveRequests(institutionId, { status: "PENDING", wardenUserId }),
  ]);

  const initialError = !caps.hostelLeaveTables
    ? "Hostel leave data is unavailable because the required database tables are not installed."
    : null;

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

  return { auth: contentAuth, blocks, leaveRequests, initialError };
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
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-12 text-center shadow-xs">
        <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#123B5A] border-t-transparent" />
        <p className="text-xs font-medium text-[#64748B]">Loading leave requests...</p>
      </div>
    </div>
  );
}