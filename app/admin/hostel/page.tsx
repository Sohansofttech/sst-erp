import { Suspense } from "react";
import {
  getHostelDashboardStats,
  getHostelBlockOccupancy,
  getRecentHostelActivity,
  getHostelAllocations,
} from "@/lib/services/institution-admin.service";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import HostelDashboardContent from "./HostelDashboardContent";

async function getDashboardData() {
  const auth = await verifyAdminPageAccess();
  if (!auth) {
    throw new Error("Authentication required");
  }
  const institutionId = auth.branding?.institutionId;
  if (!institutionId) {
    throw new Error("Institution not found");
  }

  const [stats, blockOccupancy, recentActivity, allocations] = await Promise.all([
    getHostelDashboardStats(institutionId),
    getHostelBlockOccupancy(institutionId),
    getRecentHostelActivity(institutionId, 10),
    getHostelAllocations(institutionId),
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

export default function HostelPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <HostelDashboardData />
    </Suspense>
  );
}

async function HostelDashboardData() {
  const dashboardData = await getDashboardData();
  return <HostelDashboardContent {...dashboardData} />;
}

function DashboardSkeleton() {
  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading hostel dashboard...</p>
        </div>
      </div>
    </div>
  );
}
