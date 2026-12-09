import { Suspense } from "react";
import { verifySecurityPageAccess } from "@/lib/security/security-page-guard";
import {
  getCampusInOutLogs,
  getVisitorPasses,
} from "@/lib/services/institution-admin.service";

interface CampusLog {
  id: string;
  studentId: string;
  logType: string;
  timestamp: string;
  gateName: string;
  verifiedBy?: string | null;
  student?: { id: string; fullName: string | null; rollNumber: string | null } | null;
}

interface VisitorRecord {
  id: string;
  passNumber: string;
  visitorName: string;
  phoneNumber: string;
  status: string;
  checkInTime: string;
  checkOutTime: string | null;
  purpose: string;
  hostName: string;
  gateName: string;
}

interface SecurityData {
  campusLogs: CampusLog[];
  visitors: VisitorRecord[];
  loading: boolean;
  error: string | null;
}

function DashboardSkeleton() {
  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-[#64748B]">Loading security dashboard...</p>
        </div>
      </div>
    </div>
  );
}

async function SecurityDashboardContent() {
  const auth = await verifySecurityPageAccess();

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().split("T")[0];

  const data: SecurityData = {
    campusLogs: [],
    visitors: [],
    loading: false,
    error: null,
  };

  try {
    const [logs, visitors] = await Promise.all([
      getCampusInOutLogs(auth.institutionId, 50, 0),
      getVisitorPasses(auth.institutionId, 50, 0),
    ]);

    data.campusLogs = logs.map((log: any) => ({
      id: String(log.id),
      studentId: String(log.studentId),
      logType: String(log.logType),
      timestamp:
        log.timestamp instanceof Date
          ? log.timestamp.toISOString()
          : String(log.timestamp || ""),
      gateName: String(log.gateName || "Main Gate"),
      verifiedBy: log.verifiedBy ?? null,
      student: log.student
        ? {
            id: String(log.student.id),
            fullName: log.student.fullName ?? null,
            rollNumber: log.student.rollNumber ?? null,
          }
        : null,
    }));

    data.visitors = visitors.map((v: any) => ({
      id: String(v.id),
      passNumber: String(v.passNumber || ""),
      visitorName: String(v.visitorName || ""),
      phoneNumber: String(v.phoneNumber || ""),
      status: String(v.status || ""),
      checkInTime:
        v.checkInTime instanceof Date
          ? v.checkInTime.toISOString()
          : String(v.checkInTime || ""),
      checkOutTime:
        v.checkOutTime instanceof Date
          ? v.checkOutTime.toISOString()
          : v.checkOutTime ?? null,
      purpose: String(v.purpose || ""),
      hostName: String(v.hostName || ""),
      gateName: String(v.gateName || ""),
    }));
  } catch (err: any) {
    data.error = err?.message || "Failed to load security dashboard data.";
  }

  const isDemoMode =
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  if (
    isDemoMode &&
    data.campusLogs.length === 0 &&
    data.visitors.length === 0 &&
    !data.error
  ) {
    data.campusLogs = [
      {
        id: "demo-log-1",
        studentId: "demo-student-1",
        logType: "ENTRY",
        timestamp: new Date().toISOString(),
        gateName: "Main Gate",
        verifiedBy: "Security Desk",
        student: { id: "demo-student-1", fullName: "Aarav Sharma", rollNumber: "CS2024001" },
      },
      {
        id: "demo-log-2",
        studentId: "demo-student-2",
        logType: "EXIT",
        timestamp: new Date().toISOString(),
        gateName: "Hostel Gate",
        verifiedBy: "RFID Scanner",
        student: { id: "demo-student-2", fullName: "Priya Patel", rollNumber: "CS2024002" },
      },
    ];
    data.visitors = [
      {
        id: "demo-visitor-1",
        passNumber: "VP-2024-0001",
        visitorName: "Ramesh Gupta",
        phoneNumber: "+91 98765 43210",
        status: "CHECKED_IN",
        checkInTime: new Date().toISOString(),
        checkOutTime: null,
        purpose: "Parent Meeting",
        hostName: "Dr. Anand Rao",
        gateName: "Main Security Gate",
      },
    ];
  }
  const entriesToday = data.campusLogs.filter(
    (l) => l.logType === "ENTRY" && l.timestamp.startsWith(todayStr)
  ).length;
  const exitsToday = data.campusLogs.filter(
    (l) => l.logType === "EXIT" && l.timestamp.startsWith(todayStr)
  ).length;
  const netOccupancy = Math.max(0, entriesToday - exitsToday);
  const recentMovements = data.campusLogs.slice(0, 10);
  const activeVisitors = data.visitors.filter((v) => v.status === "CHECKED_IN").length;
  const visitorsToday = data.visitors.filter((v) => v.checkInTime.startsWith(todayStr)).length;
  const recentVisitors = data.visitors.slice(0, 10);

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-[#123B5A] text-white flex items-center justify-center font-bold text-xl">
            S
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#202936]">Security Dashboard</h1>
            <p className="text-sm text-[#64748B]">
              Campus gate access, visitor passes, and movement monitoring
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-4">
          <p className="text-xs text-[#64748B]">
            Role: {auth.role}&nbsp;|&nbsp;Institution: {auth.institutionName}&nbsp;|&nbsp;User:
            {auth.fullName}
          </p>
        </div>

        {isDemoMode && (data.campusLogs.length > 0 || data.visitors.length > 0) && (
          <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3 text-xs text-[#92400E] font-bold">
            DEMO DATA
          </div>
        )}

        {data.error && (
          <div className="bg-[#FEE2E2] border border-[#FECACA] rounded-xl p-4 text-xs text-[#DC2626]">
            {data.error}
          </div>
        )}

        {data.loading && !data.error && (
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
            <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs text-[#64748B]">Loading security data...</p>
          </div>
        )}

        {!data.loading && !data.error && data.campusLogs.length === 0 && data.visitors.length === 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
            <p className="text-xs text-[#64748B]">
              No security data available for this institution today.
            </p>
          </div>
        )}

        {!data.loading && !data.error && (data.campusLogs.length > 0 || data.visitors.length > 0) && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Student Entries Today</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{entriesToday}</h3>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Student Exits Today</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{exitsToday}</h3>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Est. On Campus</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{netOccupancy}</h3>
                <p className="text-[10px] text-[#64748B] mt-1">Entries minus exits (depends on complete scan data)</p>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Active Visitors</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{activeVisitors}</h3>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Visitors Today</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{visitorsToday}</h3>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF]">
              <div className="px-6 py-4 border-b border-[#E5E9EF] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1E293B]">Recent Campus Movements</h2>
                <p className="text-[10px] text-[#64748B]">Database-backed gate logs</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="text-[#64748B] border-b border-[#E5E9EF]">
                      <th className="text-left px-6 py-3 font-semibold">Timestamp</th>
                      <th className="text-left px-6 py-3 font-semibold">Student</th>
                      <th className="text-left px-6 py-3 font-semibold">Roll No</th>
                      <th className="text-left px-6 py-3 font-semibold">Type</th>
                      <th className="text-left px-6 py-3 font-semibold">Gate</th>
                      <th className="text-left px-6 py-3 font-semibold">Verified By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentMovements.length === 0 ? (
                      <tr>
                        <td className="px-6 py-4 text-center text-[#64748B]" colSpan={6}>
                          No campus movement records.
                        </td>
                      </tr>
                    ) : (
                      recentMovements.map((log) => (
                        <tr key={log.id} className="border-b border-[#E5E9EF] hover:bg-[#F8FAFC]">
                          <td className="px-6 py-3 text-[#1E293B]">
                            {new Date(log.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </td>
                          <td className="px-6 py-3 font-semibold text-[#1E293B]">
                            {log.student?.fullName || "Student"}
                          </td>
                          <td className="px-6 py-3 font-mono text-[#64748B]">
                            {log.student?.rollNumber || "N/A"}
                          </td>
                          <td className="px-6 py-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                log.logType === "ENTRY"
                                  ? "bg-[#EFF6FF] text-[#123B5A]"
                                  : "bg-[#F1F5F9] text-[#64748B]"
                              }`}
                            >
                              {log.logType}
                            </span>
                          </td>
                          <td className="px-6 py-3 text-[#64748B]">{log.gateName}</td>
                          <td className="px-6 py-3 text-[#64748B]">{log.verifiedBy || "RFID Scanner"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] mt-4 lg:mt-0">
              <div className="px-6 py-4 border-b border-[#E5E9EF] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1E293B]">Recent Visitor Records</h2>
                <p className="text-[10px] text-[#F59E0B] font-bold">In-memory / demo data</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="text-[#64748B] border-b border-[#E5E9EF]">
                      <th className="text-left px-6 py-3 font-semibold">Pass No</th>
                      <th className="text-left px-6 py-3 font-semibold">Visitor</th>
                      <th className="text-left px-6 py-3 font-semibold">Purpose</th>
                      <th className="text-left px-6 py-3 font-semibold">Host</th>
                      <th className="text-left px-6 py-3 font-semibold">Gate</th>
                      <th className="text-left px-6 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentVisitors.length === 0 ? (
                      <tr>
                        <td className="px-6 py-4 text-center text-[#64748B]" colSpan={6}>
                          No visitor records.
                        </td>
                      </tr>
                    ) : (
                      recentVisitors.map((v) => (
                        <tr key={v.id} className="border-b border-[#E5E9EF] hover:bg-[#F8FAFC]">
                          <td className="px-6 py-3 font-mono text-[#F5A000] font-bold">{v.passNumber}</td>
                          <td className="px-6 py-3 font-semibold text-[#1E293B]">{v.visitorName}</td>
                          <td className="px-6 py-3 text-[#64748B]">{v.purpose}</td>
                          <td className="px-6 py-3 text-[#64748B]">{v.hostName}</td>
                          <td className="px-6 py-3 text-[#64748B]">{v.gateName}</td>
                          <td className="px-6 py-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                v.status === "CHECKED_IN"
                                  ? "bg-[#EFF6FF] text-[#123B5A]"
                                  : "bg-[#F1F5F9] text-[#64748B]"
                              }`}
                            >
                              {v.status === "CHECKED_IN" ? "On Campus" : "Checked Out"}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="px-6 py-3 border-t border-[#E5E9EF]">
                <p className="text-[10px] text-[#64748B]">
                  Visitor data is held in process memory for the current session only and is
                  not permanently stored. Records are lost when the server restarts.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function SecurityDashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <SecurityDashboardContent />
    </Suspense>
  );
}