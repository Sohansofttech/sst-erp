import { Suspense } from "react";
import { verifySecurityPageAccess } from "@/lib/security/security-page-guard";

function ReportsSkeleton() {
  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading security reports...</p>
        </div>
      </div>
    </div>
  );
}

async function ReportsContent() {
  await verifySecurityPageAccess();

  const sections = [
    "Daily Gate Activity",
    "Visitor Reports",
    "Student Entry/Exit Reports",
    "Incident Reports",
    "Security Staff Duty Reports",
  ];

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-[#123B5A] text-white flex items-center justify-center font-bold text-xl">
            R
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#202936]">Security Reports</h1>
            <p className="text-sm text-[#64748B]">
              Security analytics, summaries and operational reports.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <p className="text-sm font-bold text-[#1E293B] mb-2">Coming Soon</p>
          <p className="text-xs text-[#64748B]">
            Security reporting functionality will be available soon.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sections.map((s) => (
            <div key={s} className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-6">
              <h2 className="text-sm font-bold text-[#1E293B] mb-2">{s}</h2>
              <p className="text-xs text-[#64748B]">No report data to display yet.</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function SecurityReportsPage() {
  return (
    <Suspense fallback={<ReportsSkeleton />}>
      <ReportsContent />
    </Suspense>
  );
}