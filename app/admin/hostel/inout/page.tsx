import { Suspense } from "react";
import { verifyAdminPageAccess } from "@/lib/security/admin-page-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getCampusInOutLogs, getHostelBlocks } from "@/lib/services/institution-admin.service";
import InOutContent from "./InOutContent";

async function getInOutData() {
  const auth = await verifyAdminPageAccess({ requiredPermission: PERMISSIONS.HOSTEL_INOUT_READ });
  const institutionId = auth.institutionId;

  const [blocks, logs] = await Promise.all([
    getHostelBlocks(institutionId),
    getCampusInOutLogs(institutionId, { limit: 100 }),
  ]);

  return { auth, blocks, logs };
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