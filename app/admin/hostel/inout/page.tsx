import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { getCampusInOutLogs, getHostelBlocks } from "@/lib/services/institution-admin.service";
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

  const [blocks, rawLogs] = await Promise.all([
    getHostelBlocks(institutionId),
    getCampusInOutLogs(institutionId, 100, 0),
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
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading student in/out logs...</p>
        </div>
      </div>
    </div>
  );
}