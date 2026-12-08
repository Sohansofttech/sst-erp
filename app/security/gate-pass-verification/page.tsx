import { Suspense } from "react";
import { verifySecurityPageAccess } from "@/lib/security/security-page-guard";

function VerificationSkeleton() {
  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading gate pass verification...</p>
        </div>
      </div>
    </div>
  );
}

async function GatePassVerificationContent() {
  await verifySecurityPageAccess();

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-[#123B5A] text-white flex items-center justify-center font-bold text-xl">
            V
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#202936]">Gate Pass Verification</h1>
            <p className="text-sm text-[#64748B]">
              Verify visitor and gate passes at security checkpoints.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <p className="text-sm font-bold text-[#1E293B] mb-2">Coming Soon</p>
          <p className="text-xs text-[#64748B]">
            Verification functionality will be available soon.
          </p>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-6">
          <h2 className="text-sm font-bold text-[#1E293B] mb-2">Recent Verification Activity</h2>
          <p className="text-xs text-[#64748B]">
            No verification activity to display yet.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function GatePassVerificationPage() {
  return (
    <Suspense fallback={<VerificationSkeleton />}>
      <GatePassVerificationContent />
    </Suspense>
  );
}