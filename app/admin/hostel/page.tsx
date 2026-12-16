import { Suspense } from "react";
import { notFound } from "next/navigation";
import {
  detectHostelSchemaCapabilities,
  getHostelDashboardStats,
  getHostelBlockOccupancy,
  getRecentHostelActivity,
  getHostelAllocations,
  getHostelBlocks,
  getHostelAttendance,
  getHostelLeaveRequests,
  getHostelMaintenanceTickets,
  getCampusInOutLogs,
} from "@/lib/services/institution-admin.service";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { getHostelPageExperience } from "@/lib/security/hostel-page-routing";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";
import HostelDashboardContent from "./HostelDashboardContent";
import InstitutionHostelManagementContent from "./InstitutionHostelManagementContent";

// The hostel workspace branches by authenticated role and queries live DB state at request time,
// underneath a layout-level auth guard, so it cannot validate an unauthenticated instant shell.
export const instant = false;

type VerifiedAdminAuth = NonNullable<Awaited<ReturnType<typeof verifyAdminPageAccess>>>;

async function getDashboardData(auth: VerifiedAdminAuth) {
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) {
    throw new Error("Institution not found");
  }
  const wardenUserId = getScopedWardenUserId(auth.role, auth.userId);

  const [stats, blockOccupancy, recentActivity, allocations] = await Promise.all([
    getHostelDashboardStats(institutionId, wardenUserId),
    getHostelBlockOccupancy(institutionId, wardenUserId),
    getRecentHostelActivity(institutionId, 10, wardenUserId),
    getHostelAllocations(institutionId, undefined, wardenUserId),
  ]);

  const contentAuth = {
    userId: auth.userId,
    role: auth.role,
    institutionId,
    fullName: auth.fullName,
    email: auth.email,
    institutionName: auth.institutionName || auth.branding?.displayName || "",
  };

  return {
    auth: contentAuth,
    stats,
    blockOccupancy,
    recentActivity,
    totalAllocations: allocations.length,
  };
}

async function getInstitutionManagementData(auth: VerifiedAdminAuth) {
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) throw new Error("Institution not found");

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const [caps, stats, rawBlocks, blockOccupancy, allocations, attendanceResult, leaveResult, openMaintenanceResult, assignedMaintenanceResult, inProgressMaintenanceResult, inOutRaw] = await Promise.all([
    detectHostelSchemaCapabilities(),
    getHostelDashboardStats(institutionId),
    getHostelBlocks(institutionId),
    getHostelBlockOccupancy(institutionId),
    getHostelAllocations(institutionId),
    getHostelAttendance(institutionId, { startDate: today, endDate: tomorrow }),
    getHostelLeaveRequests(institutionId, { status: "PENDING", take: 10 }),
    getHostelMaintenanceTickets(institutionId, { status: "OPEN", take: 10 }),
    getHostelMaintenanceTickets(institutionId, { status: "ASSIGNED", take: 10 }),
    getHostelMaintenanceTickets(institutionId, { status: "IN_PROGRESS", take: 10 }),
    getCampusInOutLogs(institutionId, 10, 0),
  ]);

  const schemaErrors = {
    infrastructure: !caps.hostelInfrastructureTables
      ? "Hostel building, room, and bed tables are not installed on this database."
      : null,
    attendance: !caps.hostelAttendanceTables
      ? "Hostel attendance data is unavailable because the required database tables are not installed."
      : null,
    leave: !caps.hostelLeaveTables
      ? "Hostel leave data is unavailable because the required database tables are not installed."
      : null,
    maintenance: !caps.hostelMaintenanceTables
      ? "Hostel maintenance data is unavailable because the required database tables are not installed."
      : null,
  };

  const contentAuth = {
    userId: auth.userId,
    role: auth.role,
    institutionId,
    fullName: auth.fullName,
    email: auth.email,
    institutionName: auth.institutionName || auth.branding?.displayName || "",
  };
  const blocks = rawBlocks.map((block) => ({ ...block, _count: { rooms: block.rooms?.length ?? 0 } }));
  const attendance = attendanceResult.logs.map((log: any) => {
    const allocationBed = log.student?.hostelAllocation?.bed;
    const allocationRoom = allocationBed?.room;
    const allocationBlock = allocationRoom?.block;
    return {
      id: log.id,
      studentId: log.studentId,
      student: {
        id: log.student?.id || log.studentId,
        fullName: log.student?.fullName || "Unknown Student",
        studentId: log.student?.rollNumber || log.student?.admissionNumber || log.studentId,
      },
      blockId: allocationBlock?.id || null,
      block: allocationBlock ? { name: allocationBlock.name, type: allocationBlock.type } : null,
      roomId: allocationRoom?.id || null,
      room: allocationRoom ? { roomNumber: allocationRoom.roomNumber, floor: allocationRoom.floor ?? null } : null,
      bedId: allocationBed?.id || null,
      bed: allocationBed ? { bedNumber: allocationBed.bedNumber } : null,
      status: log.status,
      markedBy: log.markedBy?.fullName ? { fullName: log.markedBy.fullName } : null,
      markedAt: log.updatedAt || log.createdAt || log.date,
      notes: log.notes || null,
    };
  });
  const leaveRequests = leaveResult.requests.map((request) => ({
    id: request.id,
    studentId: request.studentId,
    student: {
      id: request.student?.id || request.studentId,
      fullName: request.student?.fullName || "Unknown Student",
      studentId: request.student?.rollNumber || request.student?.admissionNumber || request.studentId,
    },
    leaveType: request.leaveType,
    startDate: request.departureDate,
    endDate: request.returnDate,
    totalDays: Math.max(1, Math.ceil((new Date(request.returnDate).getTime() - new Date(request.departureDate).getTime()) / 86400000)),
    reason: request.purpose,
    destination: request.destination ?? undefined,
    contactPhone: request.emergencyContact ?? undefined,
    status: request.status,
    submittedAt: request.createdAt,
    reviewedAt: request.approvalRequest?.reviewedAt ?? undefined,
    reviewNotes: request.approvalRequest?.adminRemarks ?? undefined,
  }));
  const tickets = [
    ...openMaintenanceResult.tickets,
    ...assignedMaintenanceResult.tickets,
    ...inProgressMaintenanceResult.tickets,
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((ticket) => ({
    ...ticket,
    ticketNumber: `MT-${String(ticket.id).slice(0, 6).toUpperCase()}`,
    reportedBy: { fullName: ticket.reportedBy?.fullName || "Staff" },
    assignedTo: ticket.assignedTo?.fullName ? { fullName: ticket.assignedTo.fullName } : null,
  }));
  const logs = inOutRaw.map((log) => ({
    id: log.id,
    studentId: log.studentId,
    student: {
      id: log.student.id,
      fullName: log.student.fullName || "Unknown Student",
      studentId: log.student.rollNumber,
      hostelAllocation: null,
    },
    type: (log.logType === "ENTRY" ? "ENTRY" : "EXIT") as "ENTRY" | "EXIT",
    gateId: log.id,
    gate: { name: log.gateName || "Main Gate", location: "Campus Entrance" },
    timestamp: log.timestamp,
    verifiedBy: log.verifiedBy ? { fullName: log.verifiedBy } : undefined,
    status: "VERIFIED" as const,
  }));

  return {
    auth: contentAuth,
    stats,
    blocks,
    rawBlocks,
    blockOccupancy,
    allocations,
    attendance,
    leaveRequests,
    tickets,
    logs,
    schemaErrors,
  };
}

export default function HostelPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <HostelDashboardData />
    </Suspense>
  );
}

async function HostelDashboardData() {
  const auth = await verifyAdminPageAccess();
  if (!auth) throw new Error("Authentication required");
  const experience = getHostelPageExperience(auth.role);
  if (experience === "warden") {
    const dashboardData = await getDashboardData(auth);
    return <HostelDashboardContent {...dashboardData} />;
  }
  if (experience === "institution-admin") {
    const managementData = await getInstitutionManagementData(auth);
    return <InstitutionHostelManagementContent {...managementData} />;
  }
  notFound();
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-12 text-center shadow-xs">
        <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#123B5A] border-t-transparent" />
        <p className="text-xs font-medium text-[#64748B]">Loading hostel management...</p>
      </div>
    </div>
  );
}
