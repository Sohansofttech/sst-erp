import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { detectHostelSchemaCapabilities, getHostelBlocks, getHostelBlockOccupancy } from "@/lib/services/institution-admin.service";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";
import BuildingsContent from "./BuildingsContent";

async function getBuildingsData() {
  const auth = await verifyAdminPageAccess();
  if (!auth) {
    throw new Error("Authentication required");
  }
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) {
    throw new Error("Institution not found");
  }
  const wardenUserId = getScopedWardenUserId(auth.role, auth.userId);

  const [caps, rawBlocks, blockOccupancy] = await Promise.all([
    detectHostelSchemaCapabilities(),
    getHostelBlocks(institutionId, wardenUserId),
    getHostelBlockOccupancy(institutionId, wardenUserId),
  ]);

  const initialError = !caps.hostelInfrastructureTables
    ? "Hostel building, room, and bed tables are not installed on this database."
    : null;

  const blocks = rawBlocks.map((b) => ({
    ...b,
    _count: { rooms: b.rooms?.length ?? 0 },
  }));

  const contentAuth = {
    userId: auth.userId,
    role: auth.role,
    institutionId,
    fullName: auth.fullName,
    email: auth.email,
    institutionName: auth.institutionName || auth.branding?.displayName || "",
  };

  return { auth: contentAuth, blocks, blockOccupancy, initialError };
}

export default async function BuildingsPage() {
  const data = await getBuildingsData();

  return (
    <Suspense fallback={<BuildingsSkeleton />}>
      <BuildingsContent {...data} />
    </Suspense>
  );
}

function BuildingsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-12 text-center shadow-xs">
        <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#123B5A] border-t-transparent" />
        <p className="text-xs font-medium text-[#64748B]">Loading buildings &amp; rooms...</p>
      </div>
    </div>
  );
}