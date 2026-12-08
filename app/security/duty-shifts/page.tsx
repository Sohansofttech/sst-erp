import { Suspense } from "react";
import { verifySecurityPageAccess } from "@/lib/security/security-page-guard";

function DutyShiftsSkeleton() {
  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading duty & shifts...</p>
        </div>
      </div>
    </div>
  );
}

async function DutyShiftsContent() {
  await verifySecurityPageAccess();

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-[#123B5A] text-white flex items-center justify-center font-bold text-xl">
            D
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#202936]">Duty & Shift Management</h1>
            <p className="text-sm text-[#64748B]">
              Manage security duty schedules, shifts and guard availability.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
            <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Today&apos;s Schedule</p>
            <h3 className="text-2xl font-black text-[#1E293B] mt-1">—</h3>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
            <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Shift Assignments</p>
            <h3 className="text-2xl font-black text-[#1E293B] mt-1">—</h3>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
            <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Guard Availability</p>
            <h3 className="text-2xl font-black text-[#1E293B] mt-1">—</h3>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
            <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Shift Handover</p>
            <h3 className="text-2xl font-black text-[#1E293B] mt-1">—</h3>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <p className="text-sm font-bold text-[#1E293B] mb-2">Coming Soon</p>
          <p className="text-xs text-[#64748B]">
            Duty & shift management functionality will be available soon.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-6">
            <h2 className="text-sm font-bold text-[#1E293B] mb-2">Today&apos;s Duty Schedule</h2>
            <p className="text-xs text-[#64748B]">No schedule data to display yet.</p>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-6">
            <h2 className="text-sm font-bold text-[#1E293B] mb-2">Shift Handover</h2>
            <p className="text-xs text-[#64748B]">No handover records to display yet.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DutyShiftsPage() {
  return (
    <Suspense fallback={<DutyShiftsSkeleton />}>
      <DutyShiftsContent />
    </Suspense>
  );
}