import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { getHostelAttendance, getHostelBlocks } from "@/lib/services/institution-admin.service";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";
import AttendanceContent from "./AttendanceContent";

async function getAttendanceData() {
  const auth = await verifyAdminPageAccess();
  if (!auth) {
    throw new Error("Authentication required");
  }
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) {
    throw new Error("Institution not found");
  }
  const wardenUserId = getScopedWardenUserId(auth.role, auth.userId);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const [blocks, attendanceResult] = await Promise.all([
    getHostelBlocks(institutionId, wardenUserId),
    getHostelAttendance(institutionId, { startDate: today, endDate: tomorrow, wardenUserId }),
  ]);

  const contentAuth = {
    userId: auth.userId,
    role: auth.role,
    institutionId,
    fullName: auth.fullName,
    email: auth.email,
    institutionName: auth.institutionName || auth.branding?.displayName || "",
  };

  const attendance = attendanceResult.logs.map((log: any) => ({
    id: log.id,
    studentId: log.studentId,
    student: {
      id: log.student?.id || log.studentId,
      fullName: log.student?.fullName || "Unknown Student",
      studentId: log.student?.rollNumber || log.student?.admissionNumber || log.studentId,
    },
    status: log.status,
    markedBy: log.markedBy || null,
    markedAt: log.updatedAt || log.createdAt || log.date,
    notes: log.notes || null,
  }));

  return { auth: contentAuth, blocks, attendance };
}

export default async function AttendancePage() {
  const data = await getAttendanceData();

  return (
    <Suspense fallback={<AttendanceSkeleton />}>
      <AttendanceContent {...data} />
    </Suspense>
  );
}

function AttendanceSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-12 text-center shadow-xs">
        <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#123B5A] border-t-transparent" />
        <p className="text-xs font-medium text-[#64748B]">Loading hostel attendance...</p>
      </div>
    </div>
  );
}