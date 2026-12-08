"use client";

import React, { useCallback, useEffect, useState } from "react";

interface VisitorRecord {
  id: string;
  passNumber: string;
  visitorName: string;
  phoneNumber: string;
  idProofType?: string | null;
  idProofNumber?: string | null;
  organization?: string | null;
  purpose: string;
  hostName: string;
  hostDepartment?: string | null;
  gateName?: string | null;
  vehicleNumber?: string | null;
  checkInTime: string;
  checkOutTime: string | null;
  status: string;
  issuedBy?: string | null;
}

interface ApiError {
  error?: string;
  message?: string;
}

interface VisitorManagementProps {
  userRole: string;
}

export function VisitorManagement({ userRole }: VisitorManagementProps) {
  const canWrite = userRole === "SECURITY_SUPERVISOR";

  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState<string | null>(null);
  const [visitorModal, setVisitorModal] = useState<{ open: boolean; visitor: VisitorRecord | null }>({
    open: false,
    visitor: null,
  });

  // Registration form state
  const [regData, setRegData] = useState({
    visitorName: "",
    phoneNumber: "",
    idProofType: "Aadhaar Card",
    idProofNumber: "",
    organization: "",
    purpose: "",
    hostName: "",
    hostDepartment: "",
    gateName: "Main Security Gate",
    vehicleNumber: "",
  });

  const fetchVisitors = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("tab", "visitors");
      const res = await fetch(`/api/security/gate-management?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as ApiError;
        throw new Error(err.error || "Failed to load visitor records.");
      }
      const json = await res.json();
      if (!json.success) {
        throw new Error((json as ApiError).error || "Failed to load visitor records.");
      }
      setVisitors((json.data?.visitors || []) as VisitorRecord[]);
    } catch (err: any) {
      setError(err.message || "Failed to load visitor records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVisitors();
  }, [fetchVisitors]);

  const filteredVisitors = visitors.filter((v) => {
    const matchSearch =
      v.visitorName?.toLowerCase().includes(search.toLowerCase()) ||
      v.passNumber?.toLowerCase().includes(search.toLowerCase()) ||
      v.hostName?.toLowerCase().includes(search.toLowerCase()) ||
      v.vehicleNumber?.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === "ALL" || v.status === statusFilter;
    return matchSearch && matchStatus;
  });

  const activeVisitorsCount = filteredVisitors.filter((v) => v.status === "CHECKED_IN").length;
  const checkedOutCount = filteredVisitors.filter((v) => v.status === "CHECKED_OUT").length;

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setIsRegistering(true);

    try {
      const res = await fetch("/api/security/gate-management", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(regData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to issue visitor pass.");
      }
      setSuccessMessage("Visitor pass issued successfully.");
      setRegData({
        visitorName: "",
        phoneNumber: "",
        idProofType: "Aadhaar Card",
        idProofNumber: "",
        organization: "",
        purpose: "",
        hostName: "",
        hostDepartment: "",
        gateName: "Main Security Gate",
        vehicleNumber: "",
      });
      await fetchVisitors();
    } catch (err: any) {
      setError(err.message || "Failed to issue visitor pass.");
    } finally {
      setIsRegistering(false);
    }
  };

  const handleCheckout = async (passId: string) => {
    setError(null);
    setSuccessMessage(null);
    setIsCheckingOut(passId);

    try {
      const res = await fetch("/api/security/gate-management", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to check out visitor.");
      }
      setSuccessMessage("Visitor checked out successfully.");
      await fetchVisitors();
    } catch (err: any) {
      setError(err.message || "Failed to check out visitor.");
    } finally {
      setIsCheckingOut(null);
    }
  };

  const openVisitorModal = (visitor: VisitorRecord | null) => {
    setVisitorModal({ open: true, visitor });
  };

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-[#123B5A] text-white flex items-center justify-center font-bold text-xl">
            V
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#202936]">Visitor Management</h1>
            <p className="text-sm text-[#64748B]">
              Register visitors, issue passes, and manage check-in/check-out.
            </p>
          </div>
        </div>

        {/* In-memory data notice */}
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3 mb-4">
          <p className="text-[10px] text-[#92400E] font-medium flex items-center gap-2">
            <span>&#9888;</span>
            Visitor records are held in process memory (temporary/demo data) and are not
            permanently persisted. Data is lost when the server restarts.
          </p>
        </div>

        {/* Error state */}
        {error && (
          <div className="bg-[#FEE2E2] border border-[#FECACA] rounded-xl p-4 text-xs text-[#DC2626]">
            {error}
          </div>
        )}

        {/* Success state */}
        {successMessage && (
          <div className="bg-[#D1FAE5] border border-[#86EFAC] rounded-xl p-4 text-xs text-[#166534]">
            {successMessage}
          </div>
        )}

        {/* Loading state */}
        {loading && !error && !successMessage && (
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
            <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs text-[#64748B]">Loading visitor records...</p>
          </div>
        )}

        {/* Visitor Registration Form (always visible, Supervisor only) */}
        {canWrite && (
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
            <h2 className="text-sm font-bold text-[#1E293B] mb-4">Register New Visitor</h2>
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="col-span-1 sm:col-span-2">
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Visitor Full Name *
                  </label>
                  <input
                    type="text"
                    name="visitorName"
                    value={regData.visitorName}
                    onChange={(e) => setRegData({ ...regData, visitorName: e.target.value })}
                    placeholder="e.g. Rajesh Kumar Sharma"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Phone Number *
                  </label>
                  <input
                    type="tel"
                    name="phoneNumber"
                    value={regData.phoneNumber}
                    onChange={(e) => setRegData({ ...regData, phoneNumber: e.target.value })}
                    placeholder="+91 98450 12345"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    ID Proof Type
                  </label>
                  <select
                    name="idProofType"
                    value={regData.idProofType}
                    onChange={(e) => setRegData({ ...regData, idProofType: e.target.value })}
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  >
                    <option value="Aadhaar Card">Aadhaar Card</option>
                    <option value="Driving License">Driving License</option>
                    <option value="Voter ID">Voter ID</option>
                    <option value="Passport">Passport</option>
                    <option value="Company / Student ID">Company / Student ID</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    ID Proof Number
                  </label>
                  <input
                    type="text"
                    name="idProofNumber"
                    value={regData.idProofNumber}
                    onChange={(e) => setRegData({ ...regData, idProofNumber: e.target.value })}
                    placeholder="XXXX-XXXX-XXXX"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Organization / Company
                  </label>
                  <input
                    type="text"
                    name="organization"
                    value={regData.organization}
                    onChange={(e) => setRegData({ ...regData, organization: e.target.value })}
                    placeholder="Parent / TCS / Courier"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Purpose of Visit *
                  </label>
                  <input
                    type="text"
                    name="purpose"
                    value={regData.purpose}
                    onChange={(e) => setRegData({ ...regData, purpose: e.target.value })}
                    placeholder="e.g. Campus Placement Discussion"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Host Contact Person *
                  </label>
                  <input
                    type="text"
                    name="hostName"
                    value={regData.hostName}
                    onChange={(e) => setRegData({ ...regData, hostName: e.target.value })}
                    placeholder="e.g. Dr. Anand Rao (HOD CSE)"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Host Department
                  </label>
                  <input
                    type="text"
                    name="hostDepartment"
                    value={regData.hostDepartment}
                    onChange={(e) => setRegData({ ...regData, hostDepartment: e.target.value })}
                    placeholder="Computer Science"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Entry Gate
                  </label>
                  <select
                    name="gateName"
                    value={regData.gateName}
                    onChange={(e) => setRegData({ ...regData, gateName: e.target.value })}
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  >
                    <option value="Main Security Gate">Main Security Gate</option>
                    <option value="North Gate">North Gate</option>
                    <option value="South Gate">South Gate</option>
                    <option value="Goods Delivery Gate 3">Goods Delivery Gate 3</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                    Vehicle Number
                  </label>
                  <input
                    type="text"
                    name="vehicleNumber"
                    value={regData.vehicleNumber}
                    onChange={(e) => setRegData({ ...regData, vehicleNumber: e.target.value })}
                    placeholder="KA-01-XX-1234 (optional)"
                    className="w-full text-xs h-9 pl-3 pr-3 bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5E9EF]">
                <button
                  type="button"
                  onClick={() => {
                    setRegData({
                      visitorName: "",
                      phoneNumber: "",
                      idProofType: "Aadhaar Card",
                      idProofNumber: "",
                      organization: "",
                      purpose: "",
                      hostName: "",
                      hostDepartment: "",
                      gateName: "Main Security Gate",
                      vehicleNumber: "",
                    });
                  }}
                  className="text-xs h-9 px-4 text-[#64748B] hover:text-[#DC2626]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRegistering}
                  className="w-full sm:w-auto h-9 px-6 bg-[#F5A000] hover:bg-[#DE9100] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors"
                >
                  {isRegistering ? "Issuing Pass..." : "Issue Visitor Pass"}
                </button>
              </div>
            </form>
          </div>
        )}

        {!canWrite && (
          <div className="bg-[#F1F5F9] border border-[#E5E9EF] rounded-xl p-4">
            <p className="text-xs text-[#64748B]">
              Visitor registration and check-out require Security Supervisor privileges.
              Your role ({userRole}) has read-only access to visitor records.
            </p>
          </div>
        )}

        {/* Empty state (no visitors) */}
        {!loading && !error && filteredVisitors.length === 0 && !canWrite && (
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
            <p className="text-xs text-[#64748B]">
              No visitor records match the current filters.
            </p>
          </div>
        )}

        {/* Visitor List + KPIs (when visitors exist)} */}
        {!loading && !error && filteredVisitors.length > 0 && (
          <>
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Total Visitors</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{filteredVisitors.length}</h3>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">On Campus</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{activeVisitorsCount}</h3>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Checked Out</p>
                <h3 className="text-2xl font-black text-[#1E293B] mt-1">{checkedOutCount}</h3>
              </div>
            </div>

            {/* Search & Filter */}
            <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-4">
              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                <div className="relative flex-1 sm:w-80">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center text-[#94A3B8]">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>
                  <input
                    type="text"
                    placeholder="Search name, pass no, host, vehicle..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8FAFC] border border-[#E5E9EF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "ALL" | "CHECKED_IN" | "CHECKED_OUT")}
                  className="w-full sm:w-48 text-xs h-9 px-2.5 rounded-lg border border-[#E5E9EF] bg-[#F8FAFC] text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                >
                  <option value="ALL">All Status</option>
                  <option value="CHECKED_IN">On Campus (In)</option>
                  <option value="CHECKED_OUT">Checked Out</option>
                </select>
              </div>
            </div>

            {/* Visitor List */}
            <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF]">
              <div className="px-6 py-4 border-b border-[#E5E9EF] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1E293B]">Visitor Ledger</h2>
                <p className="text-[10px] text-[#64748B]">{filteredVisitors.length} record(s)</p>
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
                      {canWrite && (
                        <th className="text-right px-6 py-3 font-semibold">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVisitors.map((v) => (
                      <tr
                        key={v.id}
                        className={`border-b border-[#E5E9EF] hover:bg-[#F8FAFC] ${
                          v.status === "CHECKED_IN" ? "bg-[#EFF6FF]/30" : ""
                        }`}
                      >
                        <td className="px-6 py-3 font-mono text-[#F5A000] font-bold">{v.passNumber}</td>
                        <td className="px-6 py-3 font-semibold text-[#1E293B]">{v.visitorName}</td>
                        <td className="px-6 py-3 text-[#64748B]">{v.purpose}</td>
                        <td className="px-6 py-3 text-[#64748B]">{v.hostName}</td>
                        <td className="px-6 py-3 text-[#64748B]">{v.gateName || "Main Gate"}</td>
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
                        {canWrite && (
                          <td className="text-right px-6 py-3 whitespace-nowrap">
                            <button
                              onClick={() => openVisitorModal(v)}
                              className="h-7 px-2 text-[11px] border-[#CBD5E1] text-[#64748B] hover:bg-[#F8FAFC] rounded"
                              title="View Details"
                            >
                              Details
                            </button>
                            {v.status === "CHECKED_IN" && (
                              <button
                                onClick={() => handleCheckout(v.id)}
                                disabled={isCheckingOut === v.id}
                                className="ml-1 h-7 px-2 text-[11px] bg-[#EF4444] hover:bg-[#DC2626] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded"
                                title="Check Out Visitor"
                              >
                                Check Out
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* Empty state when visitors exist but all filtered out */}
        {!loading && !error && filteredVisitors.length === 0 && canWrite && (
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-12 text-center">
            <p className="text-xs text-[#64748B]">
              No visitor records match the current filters.
            </p>
          </div>
        )}

        {/* Visitor Details Modal */}
        {visitorModal.open && visitorModal.visitor ? (
          <>
            {(() => {
              const v = visitorModal.visitor;
              return (
                <div className="fixed inset-0 z-50 flex items-center justify-center">
                  <div
                    className="fixed inset-0 bg-black/40 backdrop-blur-sm"
                    onClick={() => setVisitorModal({ open: false, visitor: null })}
                  />
                  <div className="bg-white rounded-xl shadow-2xl border border-[#E5E9EF] w-full max-w-md p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-sm font-bold text-[#1E293B]">Visitor Pass Details</h2>
                      <button
                        onClick={() => setVisitorModal({ open: false, visitor: null })}
                        className="text-[#64748B] hover:text-[#DC2626]"
                      >
                        &#215;
                      </button>
                    </div>
                    <div className="p-4 rounded-xl border border-[#F5A000]/30 bg-[#EFF6FF] text-center space-y-2 mb-4">
                      <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-[#F5A000] uppercase tracking-wider">
                        <span>&#128330;</span> Campus Visitor Pass
                      </div>
                      <h3 className="text-2xl font-black font-mono text-[#1E293B]">{v.passNumber}</h3>
                      <p className="text-sm font-bold text-[#1E293B]">{v.visitorName}</p>
                      <p className="text-xs text-[#64748B]">
                        {v.organization} • {v.phoneNumber}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs bg-[#F8FAFC] p-3 rounded-lg border border-[#E5E9EF] mb-4">
                      <div>
                        <span className="text-[#64748B] block text-[11px]">Purpose</span>
                        <span className="font-semibold text-[#1E293B]">{v.purpose}</span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block text-[11px]">Visiting Host</span>
                        <span className="font-semibold text-[#1E293B]">{v.hostName}</span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block text-[11px]">Gate</span>
                        <span className="font-semibold text-[#1E293B]">{v.gateName || "Main Gate"}</span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block text-[11px]">Check-In Time</span>
                        <span className="font-semibold text-[#1E293B]">
                          {new Date(v.checkInTime).toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => setVisitorModal({ open: false, visitor: null })}
                        className="h-9 px-4 text-xs text-[#64748B] hover:text-[#DC2626]"
                      >
                        Close
                      </button>
                      {canWrite && v.status === "CHECKED_IN" && (
                        <button
                          onClick={() => {
                            setVisitorModal({ open: false, visitor: null });
                            handleCheckout(v.id);
                          }}
                          className="h-9 px-4 bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold rounded"
                        >
                          Check Out Visitor
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </>
        ) : null}
      </div>
    </div>
  );
}
