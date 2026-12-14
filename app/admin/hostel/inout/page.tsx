import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { getCampusInOutLogs, getHostelBlocks } from "@/lib/services/institution-admin.service";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";
import InOutContent from "./InOutContent";

async function getInOutData() {
  const auth = await verifyAdminPageAccess();
  if (!auth) {
    throw new Error("Authentication required");
  }
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) {
    throw new Error("Institution not found");
  }
  const wardenUserId = getScopedWardenUserId(auth.role, auth.userId);

  const [blocks, rawLogs] = await Promise.all([
    getHostelBlocks(institutionId, wardenUserId),
    getCampusInOutLogs(institutionId, 100, 0, wardenUserId),
  ]);

  // Transform campus in/out logs to match InOutContent expected structure
  const logs = rawLogs.map((log) => ({
    id: log.id,
    studentId: log.studentId,
    student: {
      id: log.student.id,
      fullName: log.student.fullName || "Unknown Student",
      studentId: log.student.rollNumber,
      batch: undefined,
      program: undefined,
      hostelAllocation: null,
    },
    type: (log.logType === "ENTRY" ? "ENTRY" : "EXIT") as "ENTRY" | "EXIT",
    gateId: log.id,
    gate: { name: log.gateName || "Main Gate", location: "Campus Entrance" },
    timestamp: log.timestamp,
    verifiedBy: log.verifiedBy ? { fullName: log.verifiedBy } : undefined,
    purpose: undefined,
    status: "VERIFIED" as const,
    notes: undefined,
  }));

  const contentAuth = {
    userId: auth.userId,
    role: auth.role,
    institutionId,
    fullName: auth.fullName,
    email: auth.email,
    institutionName: auth.institutionName || auth.branding?.displayName || "",
  };

  return { auth: contentAuth, blocks, logs };
}

export default async function InOutPage() {
  const data = await getInOutData();

  return (
    <Suspense fallback={<InOutSkeleton />}>
      <InOutContent {...data} />
    </Suspense>
  );
}

function InOutSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-12 text-center shadow-xs">
        <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#123B5A] border-t-transparent" />
        <p className="text-xs font-medium text-[#64748B]">Loading student in/out logs...</p>
      </div>
    </div>
  );
}