import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { getHostelAttendance, getHostelBlocks } from "@/lib/services/institution-admin.service";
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

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const [blocks, attendanceResult] = await Promise.all([
    getHostelBlocks(institutionId),
    getHostelAttendance(institutionId, { startDate: today, endDate: tomorrow }),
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
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading attendance...</p>
        </div>
      </div>
    </div>
  );
}