import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { detectHostelSchemaCapabilities, getHostelMaintenanceTickets, getHostelBlocks } from "@/lib/services/institution-admin.service";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";
import MaintenanceContent from "./MaintenanceContent";

async function getMaintenanceData() {
  const auth = await verifyAdminPageAccess();
  if (!auth) {
    throw new Error("Authentication required");
  }
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) {
    throw new Error("Institution not found");
  }
  const wardenUserId = getScopedWardenUserId(auth.role, auth.userId);

  const [caps, blocks, ticketsResult] = await Promise.all([
    detectHostelSchemaCapabilities(),
    getHostelBlocks(institutionId, wardenUserId),
    getHostelMaintenanceTickets(institutionId, { status: "OPEN", wardenUserId }),
  ]);

  const initialError = !caps.hostelMaintenanceTables
    ? "Hostel maintenance data is unavailable because the required database tables are not installed."
    : null;

  const contentAuth = {
    userId: auth.userId,
    role: auth.role,
    institutionId,
    fullName: auth.fullName,
    email: auth.email,
    institutionName: auth.institutionName || auth.branding?.displayName || "",
  };

  const tickets = ticketsResult.tickets.map((t: any) => ({
    ...t,
    ticketNumber: `MT-${String(t.id).slice(0, 6).toUpperCase()}`,
    reportedBy: {
      fullName: t.reportedBy?.fullName || "Staff",
    },
  }));

  return { auth: contentAuth, blocks, tickets, initialError };
}

export default async function MaintenancePage() {
  const data = await getMaintenanceData();

  return (
    <Suspense fallback={<MaintenanceSkeleton />}>
      <MaintenanceContent {...data} />
    </Suspense>
  );
}

function MaintenanceSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-12 text-center shadow-xs">
        <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#123B5A] border-t-transparent" />
        <p className="text-xs font-medium text-[#64748B]">Loading maintenance tickets...</p>
      </div>
    </div>
  );
}