"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Users,
  Briefcase,
  Building2,
  Clock,
  ArrowRight,
  Sparkles,
  TrendingUp,
  CreditCard,
  Home,
  Bus,
  CalendarDays,
  MessageSquare,
  CheckSquare,
  History,
  ShieldCheck,
  UserCheck,
  UserPlus,
  AlertCircle,
  CheckCircle2,
  XCircle,
  FileText,
  DollarSign,
  PieChart,
  BarChart3,
  Layers,
  GraduationCap,
  RefreshCw,
  Upload,
  FileSpreadsheet,
  Receipt,
} from "lucide-react";
import { TrialSubscriptionBanner } from "@/components/admin/TrialSubscriptionBanner";
import { getTerminology, isFeatureEnabled } from "@/lib/institution-type-config";

function getShortInstitutionLabel(name?: string | null, code?: string | null): string {
  const codePrefix = (code || "").trim().match(/^[A-Za-z]+/)?.[0];
  if (codePrefix && codePrefix.length >= 2) {
    return codePrefix.toUpperCase();
  }
  const cleanName = (name || "").replace(/\([^)]*\)/g, "").trim();
  const words = cleanName
    .split(/\s+/)
    .filter((w) => w.length > 0 && !["of", "and", "the", "for", "in"].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return words.map((w) => w[0].toUpperCase()).join("").slice(0, 6);
  }
  return cleanName || "Campus";
}

function formatDivisionDashboardTitle(
  divisionName: string,
  institutionName?: string | null,
  institutionCode?: string | null
): string {
  const trimmedDiv = divisionName.trim();
  const trimmedInst = (institutionName || "").trim();
  const shortInst = getShortInstitutionLabel(trimmedInst, institutionCode);

  if (trimmedInst && trimmedDiv.toLowerCase().startsWith(trimmedInst.toLowerCase())) {
    const suffix = trimmedDiv
      .slice(trimmedInst.length)
      .trim()
      .replace(/\s+Division$/i, "")
      .trim();
    return suffix ? `${shortInst} ${suffix} Dashboard` : `${shortInst} Dashboard`;
  }

  return `${trimmedDiv} Dashboard`;
}

export default function DashboardPage() {
  const {
    profile,
    stats,
    activeAcademicYear,
    isAcademicYearsLoading,
    getClassAttendanceSummaries,
    institutionKind,
    classes,
  } = useInstitution();
  const classAttendanceList = useMemo(
    () => (getClassAttendanceSummaries ? getClassAttendanceSummaries() : []),
    [getClassAttendanceSummaries]
  );
  const { activeDivisionId, activeDivision } = useDivision();
  const terms = getTerminology(institutionKind);
  const isCollegeTemplate = institutionKind === "COLLEGE";
  const isGroupTemplate = institutionKind === "SCHOOL" || institutionKind === "ACADEMY";
  const showHostelShortcut = isFeatureEnabled(institutionKind, "hostel");
  const peopleLabel = terms.learners;
  const staffLabel = terms.staff;

  const [activeChartTab, setActiveChartTab] = useState<"enrollment" | "finance" | "attendance">("enrollment");
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loadingApprovals, setLoadingApprovals] = useState(false);

  // Backend live API metrics state
  const [dashboardData, setDashboardData] = useState<any | null>(null);
  const [multiDivData, setMultiDivData] = useState<any | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [quickDecisionFeedback, setQuickDecisionFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const dashboardRequestGeneration = useRef(0);
  const dashAbortRef = useRef<AbortController | null>(null);
  const appAbortRef = useRef<AbortController | null>(null);

  const fetchDashboardMetrics = async () => {
    dashAbortRef.current?.abort();
    const controller = new AbortController();
    dashAbortRef.current = controller;
    const generation = ++dashboardRequestGeneration.current;
    const isCurrentRequest = () =>
      generation === dashboardRequestGeneration.current;
    setLoadingDashboard(true);
    setDashboardError(null);

    // Base dashboard metrics (always required).
    const basePromise = (async () => {
      try {
        const url = activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
          ? `/api/admin/dashboard?divisionId=${encodeURIComponent(activeDivisionId)}`
          : "/api/admin/dashboard";
        const res = await fetch(url, { cache: "no-store", credentials: "include", signal: controller.signal });
        const json = await res.json().catch(() => null);
        if (!isCurrentRequest()) return;
        if (res.ok && json?.success && json.data) {
          setDashboardData(json.data);
        } else {
          setDashboardError(json?.error || `Failed to load dashboard (HTTP ${res.status})`);
        }
      } catch (err: any) {
        if (err?.name === "AbortError" || !isCurrentRequest()) return;
        console.warn("Could not load live dashboard API metrics:", err);
        setDashboardError(err?.message || "Network error fetching dashboard metrics.");
      }
    })();

    // Multi-division aggregate (only when viewing all divisions).
    const multiPromise = activeDivisionId === ALL_DIVISIONS_ID
      ? (async () => {
          try {
            const mRes = await fetch("/api/admin/dashboard/multi-division", {
              cache: "no-store",
              credentials: "include",
              signal: controller.signal,
            });
            const mJson = await mRes.json().catch(() => null);
            if (!isCurrentRequest()) return;
            if (mRes.ok && mJson?.success && mJson.data) {
              setMultiDivData(mJson.data);
            }
          } catch (mErr: any) {
            if (mErr?.name === "AbortError") return;
            console.warn("Could not load multi-division metrics:", mErr);
          }
        })()
      : Promise.resolve().then(() => {
          if (isCurrentRequest()) setMultiDivData(null);
        });

    await Promise.allSettled([basePromise, multiPromise]);
    if (isCurrentRequest()) setLoadingDashboard(false);
  };

  const fetchPendingApprovals = async () => {
    appAbortRef.current?.abort();
    const controller = new AbortController();
    appAbortRef.current = controller;
    try {
      setLoadingApprovals(true);
      const res = await fetch("/api/admin/approvals?status=PENDING", {
        credentials: "include",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.data) {
        setApprovals(json.data.slice(0, 5));
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.warn("Could not load pending approvals:", err);
    } finally {
      if (!controller.signal.aborted) {
        setLoadingApprovals(false);
      }
    }
  };

  useEffect(() => {
    fetchDashboardMetrics();
    fetchPendingApprovals();
    return () => {
      dashboardRequestGeneration.current += 1;
      dashAbortRef.current?.abort();
      appAbortRef.current?.abort();
    };
  }, [activeDivisionId]);

  const handleQuickDecision = async (id: string, status: "APPROVED" | "REJECTED") => {
    try {
      setQuickDecisionFeedback(null);
      const res = await fetch("/api/admin/approvals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, status, adminRemarks: `Decision via Dashboard Executive Quick Action` }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        setApprovals((prev) => prev.filter((a) => a.id !== id));
        setQuickDecisionFeedback({ type: "success", message: `Request ${status.toLowerCase()} successfully.` });
        void fetchDashboardMetrics();
      } else {
        setQuickDecisionFeedback({ type: "error", message: json?.error || "Decision processing failed." });
      }
    } catch (err: any) {
      setQuickDecisionFeedback({ type: "error", message: err?.message || "Failed to update approval." });
    }
  };

  // Live computed metrics with fallbacks
  const liveStats = dashboardData?.stats;

  const totalStudents = liveStats?.totalStudents !== undefined ? liveStats.totalStudents : (stats.totalStudents ?? 0);
  const totalStaff = liveStats?.totalFaculty !== undefined ? liveStats.totalFaculty : (stats.totalStaff ?? 0);
  const totalAdmissions = liveStats?.pendingAdmissions !== undefined ? liveStats.pendingAdmissions : (stats.totalAdmissions ?? 0);
  const pendingApprovalsCount = liveStats?.pendingApprovals !== undefined
    ? liveStats.pendingApprovals
    : (loadingApprovals ? 0 : approvals.length);
  const totalFeesCollected = liveStats?.totalFeesCollected !== undefined
    ? `₹${(liveStats.totalFeesCollected / 100000).toFixed(2)}L`
    : (stats.totalFeesCollected ? `₹${(stats.totalFeesCollected / 100000).toFixed(1)}L` : "₹0.00L");
  const attendanceRate = liveStats?.attendanceRate || (stats.attendanceRateToday ? `${stats.attendanceRateToday}%` : "N/A");
  const totalDepartments = liveStats?.totalDepartments !== undefined ? liveStats.totalDepartments : 0;

  const effectiveActivities = Array.isArray(dashboardData?.recentActivities)
    ? dashboardData.recentActivities.map((a: any) => ({
        id: a.id,
        user: a.userName || "Administrator",
        action: a.action,
        target: a.tableName || a.entity || "general",
        timestamp: a.timestamp
          ? new Date(a.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "Recently",
      }))
    : [];

  // Real department enrollment calculated from authenticated database departments
  const deptColors = ["bg-[#16466C]", "bg-[#F5A000]", "bg-[#16466C]", "bg-[#F5A000]", "bg-[#16466C]", "bg-[#F5A000]"];
  const dynamicDeptEnrollment = Array.isArray(dashboardData?.departmentEnrollment)
    ? dashboardData.departmentEnrollment.map((dept: any, index: number) => ({
        name: dept.name,
        code: dept.code,
        count: dept.count || 0,
        capacity: dept.capacity || 0,
        percentage: dept.percentage || 0,
        color: deptColors[index % deptColors.length],
      }))
    : [];

  return (
    <div className="space-y-6">
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-xl sm:text-2xl md:text-3xl lg:whitespace-nowrap font-extrabold text-[#1E293B] tracking-tight">
            {activeDivisionId === ALL_DIVISIONS_ID
              ? "Multi-Division Executive Dashboard"
              : activeDivision
              ? formatDivisionDashboardTitle(activeDivision.name, profile.name, profile.code)
              : terms.dashboardTitle}
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            {activeDivisionId === ALL_DIVISIONS_ID
              ? "Consolidated cross-division institutional performance & division status"
              : activeDivision
              ? `Operational metrics for ${activeDivision.code} • ${activeDivision.type}`
              : profile?.institutionCategory || "Institutional governance, academic operations, and analytics"}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden sm:flex items-center gap-2 bg-[#F1F5F9] px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-xs">
            <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
            <span className="font-semibold text-[#1E293B]">Session:</span>
            <span className="font-bold text-[#F5A000]">{isAcademicYearsLoading ? "Loading..." : (dashboardData?.activeAcademicYear?.name || activeAcademicYear?.name || "Not Set")}</span>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={fetchDashboardMetrics}
            className="text-xs border-[#CBD5E1] h-8 px-2.5"
            title="Refresh metrics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingDashboard ? "animate-spin text-[#F5A000]" : "text-[#64748B]"}`} />
          </Button>

          <Link
            href="/admin/communication"
            className="inline-flex items-center justify-center rounded-[6px] bg-[#F5A000] hover:bg-[#D98E00] text-white font-semibold text-xs h-8 px-3 shadow-xs transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5 mr-1.5" /> Broadcast Notice
          </Link>
        </div>
      </div>

      {dashboardError && (
        <div role="alert" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[6px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{dashboardError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={fetchDashboardMetrics} className="rounded-[6px] shrink-0">
            Retry
          </Button>
        </div>
      )}

      {quickDecisionFeedback && (
        <div
          role="status"
          className={`rounded-[6px] border px-4 py-2.5 text-xs font-medium ${
            quickDecisionFeedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {quickDecisionFeedback.message}
        </div>
      )}

      {/* 1.5 14-Day Free Trial & Subscription Status Banner */}
      <TrialSubscriptionBanner
        subscription={dashboardData?.subscription}
        loading={loadingDashboard}
      />

      {/* 1.8 Executive Multi-Division Breakdown (Shown when 'All Divisions' selected) */}
      {activeDivisionId === ALL_DIVISIONS_ID && multiDivData?.divisions && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#123B5A] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#F5A000]" />
              Educational Divisions Breakdown ({multiDivData.divisions.length})
            </h2>
            <Link
              href="/admin/divisions"
              className="text-xs font-semibold text-[#123B5A] hover:underline flex items-center gap-1"
            >
              Manage Divisions <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {multiDivData.divisions.slice(0, 5).map((div: any) => (
              <Card key={div.id} className="border-[#E2E8F0] shadow-xs hover:border-[#123B5A] transition-all">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-[#1E293B]">{div.name}</h3>
                      <p className="text-[11px] text-[#64748B]">{div.code} • {div.type}</p>
                    </div>
                    <Badge variant={div.status === "ACTIVE" ? "default" : "secondary"} className="text-[10px]">
                      {div.status}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F1F5F9] text-center">
                    <div>
                      <span className="text-[10px] text-[#64748B] block">Students</span>
                      <span className="text-sm font-bold text-[#123B5A]">{div.studentCount}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#64748B] block">Classes</span>
                      <span className="text-sm font-bold text-[#123B5A]">{div.classCount}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#64748B] block">Faculty</span>
                      <span className="text-sm font-bold text-[#123B5A]">{div.staffCount}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* 2. Top Executive Highlight Cards Grid (Interactive Links) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <Link href="/admin/students" className="block group rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]">
        <Card className="h-full rounded-[6px] border-[#E2E8F0] shadow-xs group-hover:shadow-md group-hover:border-[#123B5A]/40 transition-all">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">{peopleLabel}</span>
              <div className="w-8 h-8 rounded-[6px] bg-[#EFF6FF] text-[#123B5A] flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-[#1E293B] mt-1.5">
              {loadingDashboard ? "..." : totalStudents.toLocaleString()}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-medium mt-1">
              <TrendingUp className="w-3 h-3 text-[#123B5A]" />
              <span>{totalStudents > 0 ? (liveStats?.studentGrowth || `View ${peopleLabel.toLowerCase()}`) : `No active ${peopleLabel.toLowerCase()}`}</span>
            </div>
          </CardContent>
        </Card>
        </Link>

        <Link href="/admin/admissions" className="block group rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]">
        <Card className="h-full rounded-[6px] border-[#E2E8F0] shadow-xs group-hover:shadow-md group-hover:border-[#123B5A]/40 transition-all">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Admissions</span>
              <div className="w-8 h-8 rounded-[6px] bg-[#FEF3C7] text-[#F5A000] flex items-center justify-center">
                <UserPlus className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-[#1E293B] mt-1.5">
              {loadingDashboard ? "..." : totalAdmissions}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-medium mt-1">
              {dashboardData?.schemaStatus?.admissions === "PENDING_MIGRATION" ? (
                <span className="text-[#F59E0B] font-medium">Setup in progress</span>
              ) : totalAdmissions > 0 ? (
                <span><span className="text-[#F5A000] font-bold">{totalAdmissions}</span> awaiting review</span>
              ) : (
                <span>No pending applications</span>
              )}
            </div>
          </CardContent>
        </Card>
        </Link>

        <Link href="/admin/fees" className="block group rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]">
        <Card className="h-full rounded-[6px] border-[#E2E8F0] shadow-xs group-hover:shadow-md group-hover:border-[#123B5A]/40 transition-all">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Collections</span>
              <div className="w-8 h-8 rounded-[6px] bg-[#EFF6FF] text-[#F5A000] flex items-center justify-center">
                <CreditCard className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-[#1E293B] mt-1.5">
              {loadingDashboard ? "..." : totalFeesCollected}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-medium mt-1">
              <span>{totalFeesCollected !== "₹0.00L" ? "Fee collections" : "No collections recorded"}</span>
            </div>
          </CardContent>
        </Card>
        </Link>

        <Link href="/admin/attendance" className="block group rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]">
        <Card className="h-full rounded-[6px] border-[#E2E8F0] shadow-xs group-hover:shadow-md group-hover:border-[#123B5A]/40 transition-all">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Attendance</span>
              <div className="w-8 h-8 rounded-[6px] bg-[#FEF3C7] text-[#F59E0B] flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-[#1E293B] mt-1.5">
              {attendanceRate}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-medium mt-1">
              <span>{attendanceRate !== "N/A" ? `${attendanceRate} recorded` : "No sessions logged"}</span>
            </div>
          </CardContent>
        </Card>
        </Link>

        <Link href="/admin/staff" className="block group rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]">
        <Card className="h-full rounded-[6px] border-[#E2E8F0] shadow-xs group-hover:shadow-md group-hover:border-[#123B5A]/40 transition-all">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">{staffLabel}</span>
              <div className="w-8 h-8 rounded-[6px] bg-[#E0E7FF] text-[#123B5A] flex items-center justify-center">
                <Briefcase className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-[#1E293B] mt-1.5">
              {loadingDashboard ? "..." : totalStaff}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-medium mt-1">
              <span>
                {isGroupTemplate
                  ? classes.length === 0
                    ? `No ${terms.groupPlural} configured`
                    : `Across ${classes.length} ${classes.length === 1 ? terms.group : terms.groupPlural}`
                  : dashboardData?.schemaStatus?.departments === "PENDING_MIGRATION"
                  ? "Departments pending setup"
                  : totalDepartments === 1
                  ? "Across 1 department"
                  : totalDepartments > 1
                  ? `Across ${totalDepartments} departments`
                  : "No departments configured"}
              </span>
            </div>
          </CardContent>
        </Card>
        </Link>

        <Link href="/admin/approvals" className="block group rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]">
        <Card className="h-full rounded-[6px] border-[#E2E8F0] shadow-xs group-hover:shadow-md group-hover:border-[#123B5A]/40 transition-all">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Approvals</span>
              <div className="w-8 h-8 rounded-[6px] bg-[#FEF3C7] text-[#F5A000] flex items-center justify-center">
                <CheckSquare className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-[#1E293B] mt-1.5">
              {loadingApprovals ? "..." : pendingApprovalsCount}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] mt-1 font-bold">
              {pendingApprovalsCount > 0 ? (
                <span className="text-[#F5A000]">Action required</span>
              ) : (
                <span className="text-[#10B981]">Queue clear</span>
              )}
            </div>
          </CardContent>
        </Card>
        </Link>
      </div>

      {/* 3. Analytics Section & Interactive Charts */}
      <Card className="shadow-xs border-white/70 bg-white/70 backdrop-blur-md">
        <CardHeader className="p-4 pb-3 border-b border-[#E2E8F0]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#F5A000]" />
                <span>Analytics & Performance</span>
              </CardTitle>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Chart Filter Tabs */}
              <div className="flex flex-wrap items-center bg-[#F1F5F9] p-1 rounded-lg border border-[#E2E8F0]">
                <button
                  onClick={() => setActiveChartTab("enrollment")}
                  className={`shrink-0 whitespace-nowrap px-3 py-1 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                    activeChartTab === "enrollment"
                      ? "bg-white text-[#F5A000] shadow-xs"
                      : "text-[#64748B] hover:text-[#1E293B]"
                  }`}
                >
                  Enrollment
                </button>
                <button
                  onClick={() => setActiveChartTab("finance")}
                  className={`shrink-0 whitespace-nowrap px-3 py-1 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                    activeChartTab === "finance"
                      ? "bg-white text-[#F5A000] shadow-xs"
                      : "text-[#64748B] hover:text-[#1E293B]"
                  }`}
                >
                  Fee Realization
                </button>
                <button
                  onClick={() => setActiveChartTab("attendance")}
                  className={`shrink-0 whitespace-nowrap px-3 py-1 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                    activeChartTab === "attendance"
                      ? "bg-white text-[#F5A000] shadow-xs"
                      : "text-[#64748B] hover:text-[#1E293B]"
                  }`}
                >
                  Attendance
                </button>
              </div>

              {/* Contextual Drill-down Action for Active Analytics Tab */}
              <Link
                href={
                  activeChartTab === "finance"
                    ? "/admin/fees"
                    : activeChartTab === "attendance"
                      ? "/admin/attendance"
                      : "/admin/students"
                }
              >
                <Button size="sm" className="bg-[#F5A000] hover:bg-[#D98E00] text-white text-xs h-7 px-3 font-semibold shadow-xs">
                  {activeChartTab === "finance"
                    ? "View Fees"
                    : activeChartTab === "attendance"
                      ? "View Attendance"
                      : "View Enrollment"}
                </Button>
              </Link>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-5">
          {activeChartTab === "enrollment" && isGroupTemplate && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-[#64748B]">
                <span>Registered {terms.learners} by {terms.group}</span>
                <span className="font-semibold text-[#1E293B]">
                  {totalStudents > 0 ? `${totalStudents.toLocaleString()} Enrolled` : `No active ${terms.learners.toLowerCase()}`}
                </span>
              </div>
              {classes.length === 0 ? (
                <div className="text-center py-8 space-y-2 border border-dashed border-[#CBD5E1] rounded-xl bg-[#F8FAFC]">
                  <Layers className="w-8 h-8 text-[#94A3B8] mx-auto opacity-60" />
                  <p className="text-xs font-semibold text-[#1E293B]">No {terms.groupPlural} configured</p>
                  <p className="text-[11px] text-[#64748B]">
                    <Link href="/admin/academics/classes" className="underline">Create {terms.groupPlural}</Link> to see enrollment here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {classes.slice(0, 5).map((cls) => (
                      <div key={cls.id} className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-bold text-[#1E293B] truncate max-w-[200px]" title={cls.name}>{cls.name}</span>
                          <span className="font-mono font-bold text-[#F5A000]">{cls.totalStudents}</span>
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {cls.courseName || cls.code} · {cls.sectionsCount} {cls.sectionsCount === 1 ? "section" : "sections"}
                        </div>
                      </div>
                  ))}
                  {classes.length > 5 && (
                    <Link
                      href="/admin/academics/classes"
                      className="text-xs font-bold text-[#F5A000] hover:underline flex items-center gap-1 mt-2"
                    >
                      View All <ArrowRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              )}
            </div>
          )}

          {activeChartTab === "enrollment" && isCollegeTemplate && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-[#64748B]">
                <span>Department Enrollment Quota vs Registered Students</span>
                <span className="font-semibold text-[#1E293B]">
                  Active Cohorts: {totalStudents > 0 ? `${totalStudents.toLocaleString()} Enrolled` : "No active students"}
                </span>
              </div>
              {dynamicDeptEnrollment.length === 0 ? (
                <div className="text-center py-8 space-y-2 border border-dashed border-[#CBD5E1] rounded-xl bg-[#F8FAFC]">
                  <Layers className="w-8 h-8 text-[#94A3B8] mx-auto opacity-60" />
                  <p className="text-xs font-semibold text-[#1E293B]">
                    {dashboardData?.schemaStatus?.departments === "PENDING_MIGRATION"
                      ? "Departments Pending Setup"
                      : "No Department Cohorts Configured"}
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Academic departments have not been created for this institution yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {dynamicDeptEnrollment.map((dept: any) => (
                      <div key={dept.code || dept.name} className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-bold text-[#1E293B] truncate max-w-[200px]" title={dept.name}>
                            {dept.name}
                          </span>
                          <span className="font-mono font-bold text-[#F5A000]">{dept.count}</span>
                        </div>
                        <div className="w-full bg-[#E2E8F0] rounded-full h-2 overflow-hidden">
                          <div
                            className={`h-2 rounded-full ${dept.color}`}
                            style={{ width: `${dept.percentage}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#64748B] mt-1.5">
                          <span>Capacity: {dept.capacity}</span>
                          <span className="font-semibold text-[#1E293B]">{dept.percentage}% Filled</span>
                        </div>
                      </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeChartTab === "finance" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
                <span className="text-xs font-bold text-[#F5A000] uppercase tracking-wider block">
                  Collected Revenues
                </span>
                <div className="text-2xl font-black text-[#1E293B]">
                  ₹{(liveStats?.feeMetrics?.totalCollected ?? 0).toLocaleString()}
                </div>
                <div className="w-full bg-[#E2E8F0] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#16466C] h-2 rounded-full transition-all"
                    style={{ width: `${liveStats?.feeMetrics?.collectionRate ?? 0}%` }}
                  />
                </div>
                <span className="text-[11px] text-[#64748B] block">
                  {liveStats?.feeMetrics?.totalInvoiced > 0
                    ? `${liveStats?.feeMetrics?.collectionRate ?? 0}% collected on time`
                    : "No fee collections recorded yet"}
                </span>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
                <span className="text-xs font-bold text-[#F5A000] uppercase tracking-wider block">
                  Pending Due (0-30 Days)
                </span>
                <div className="text-2xl font-black text-[#1E293B]">
                  ₹{(liveStats?.feeMetrics?.pendingDue ?? 0).toLocaleString()}
                </div>
                <div className="w-full bg-[#E2E8F0] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#F5A000] h-2 rounded-full transition-all"
                    style={{
                      width: `${
                        liveStats?.feeMetrics?.totalInvoiced > 0
                          ? Math.min(100, Math.round(((liveStats?.feeMetrics?.pendingDue ?? 0) / liveStats.feeMetrics.totalInvoiced) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <span className="text-[11px] text-[#64748B] block">
                  {liveStats?.feeMetrics?.pendingDue > 0 ? "Invoices within grace cycle" : "No pending dues"}
                </span>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
                <span className="text-xs font-bold text-[#EF4444] uppercase tracking-wider block">
                  Overdue (60+ Days)
                </span>
                <div className="text-2xl font-black text-[#1E293B]">
                  ₹{(liveStats?.feeMetrics?.overdue ?? 0).toLocaleString()}
                </div>
                <div className="w-full bg-[#E2E8F0] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#EF4444] h-2 rounded-full transition-all"
                    style={{
                      width: `${
                        liveStats?.feeMetrics?.totalInvoiced > 0
                          ? Math.min(100, Math.round(((liveStats?.feeMetrics?.overdue ?? 0) / liveStats.feeMetrics.totalInvoiced) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <span className="text-[11px] text-[#64748B] block">
                  {liveStats?.feeMetrics?.overdue > 0 ? "Notice alerts dispatched" : "No overdue invoices"}
                </span>
              </div>
            </div>
          )}

          {activeChartTab === "attendance" && isGroupTemplate && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {classAttendanceList.length === 0 ? (
                <div className="col-span-full text-center py-6 text-xs text-[#64748B] border border-dashed border-[#CBD5E1] rounded-xl bg-[#F8FAFC]">
                  No attendance sessions recorded for any {terms.group} yet.
                </div>
              ) : (
                classAttendanceList.slice(0, 5).map((summary) => {
                  const pct = summary.averagePercentage ?? null;
                  return (
                    <div key={summary.className} className="p-3 text-center rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                      <div className="text-[11px] font-bold text-[#64748B] truncate" title={summary.className}>{summary.className}</div>
                      <div className={`text-xl font-black mt-1 ${pct !== null ? "text-[#16466C]" : "text-[#94A3B8]"}`}>
                        {pct !== null ? `${pct}%` : "N/A"}
                      </div>
                      <div className="text-[10px] text-[#64748B] mt-0.5">
                        {pct !== null ? (pct >= 75 ? "Optimal attendance" : "Attendance shortage") : "No session records"}
                      </div>
                    </div>
                  );
                })
              )}
              {classAttendanceList.length > 5 && (
                <Link
                  href="/admin/attendance"
                  className="text-xs font-bold text-[#F5A000] hover:underline flex items-center gap-1 mt-2"
                >
                  View All <ArrowRight className="w-3 h-3" />
                </Link>
              )}
            </div>
          )}

          {activeChartTab === "attendance" && isCollegeTemplate && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "1st Year (Semester 1 & 2)", key: "1", pattern: /\b(?:1st|first|yr\s*1|year\s*1|sem(?:ester)?\s*[12])\b/i },
                { label: "2nd Year (Semester 3 & 4)", key: "2", pattern: /\b(?:2nd|second|yr\s*2|year\s*2|sem(?:ester)?\s*[34])\b/i },
                { label: "3rd Year (Semester 5 & 6)", key: "3", pattern: /\b(?:3rd|third|yr\s*3|year\s*3|sem(?:ester)?\s*[56])\b/i },
                { label: "Final Year (Semester 7 & 8)", key: "4", pattern: /\b(?:4th|fourth|final|yr\s*4|year\s*4|sem(?:ester)?\s*[78])\b/i },
              ].map((yr) => {
                const matchedClass = classAttendanceList.find((c) => yr.pattern.test(c.className));
                const avgPct = matchedClass?.averagePercentage ?? null;
                const hasAvg = avgPct !== null && avgPct !== undefined;
                return (
                  <div key={yr.key} className="p-3 text-center rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                    <div className="text-[11px] font-bold text-[#64748B]">{yr.label}</div>
                    <div className={`text-xl font-black mt-1 ${hasAvg ? "text-[#16466C]" : "text-[#94A3B8]"}`}>
                      {hasAvg ? `${avgPct}%` : "N/A"}
                    </div>
                    <div className="text-[10px] text-[#64748B] mt-0.5">
                      {hasAvg
                        ? avgPct >= 75
                          ? "Optimal attendance"
                          : "Attendance shortage"
                        : "No session records"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3B. Centralized Departmental Operations Control */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/admin/admissions" className="block group">
          <Card className="h-full border-t-4 border-t-[#F5A000] group-hover:shadow-md transition-shadow">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Admissions</span>
                <UserPlus className="w-4 h-4 text-[#F5A000]" />
              </div>
              <div className="text-2xl font-black text-[#1E293B]">
                {dashboardData?.departmentMetrics?.admissions?.total ?? liveStats?.pendingAdmissions ?? 0}
              </div>
              <p className="text-[11px] text-[#64748B]">
                {dashboardData?.departmentMetrics?.admissions?.submitted ?? 0} pending •{" "}
                {dashboardData?.departmentMetrics?.admissions?.enrolled ?? 0} enrolled
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/fees" className="block group">
          <Card className="h-full border-t-4 border-t-[#16A34A] group-hover:shadow-md transition-shadow">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Finance &amp; Accounts</span>
                <CreditCard className="w-4 h-4 text-[#16A34A]" />
              </div>
              <div className="text-2xl font-black text-[#1E293B]">
                ₹{(dashboardData?.departmentMetrics?.finance?.totalCollected ?? liveStats?.totalFeesCollected ?? 0).toLocaleString()}
              </div>
              <p className="text-[11px] text-[#64748B]">
                Outstanding: ₹{(dashboardData?.departmentMetrics?.finance?.pendingDue ?? 0).toLocaleString()}
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/hostel" className="block group">
          <Card className="h-full border-t-4 border-t-[#123B5A] group-hover:shadow-md transition-shadow">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Hostel Management</span>
                <Home className="w-4 h-4 text-[#123B5A]" />
              </div>
              <div className="text-2xl font-black text-[#1E293B]">
                {dashboardData?.departmentMetrics?.hostel?.occupiedBeds ?? 0}
              </div>
              <p className="text-[11px] text-[#64748B]">Active bed allocations</p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/transport" className="block group">
          <Card className="h-full border-t-4 border-t-[#7C3AED] group-hover:shadow-md transition-shadow">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Transport Management</span>
                <Bus className="w-4 h-4 text-[#7C3AED]" />
              </div>
              <div className="text-2xl font-black text-[#1E293B]">
                {dashboardData?.departmentMetrics?.transport?.allocatedStudents ?? 0}
              </div>
              <p className="text-[11px] text-[#64748B]">Active student route passes</p>
            </CardContent>
          </Card>
        </Link>
      </div>

      {/* 4. Quick Actions */}
      <Card className="shadow-xs">
        <CardHeader className="p-4 pb-2 border-b border-[#E2E8F0]">
          <CardTitle className="text-sm font-bold text-[#1E293B]">
            Quick Actions
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            <Link href="/admin/admissions" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#FEF3C7] text-[#F5A000] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <UserPlus className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Admissions</span>
                <span className="text-[10px] text-[#64748B]">Intake Pipeline</span>
              </div>
            </Link>

            <Link href="/admin/fees" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] text-[#F5A000] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <CreditCard className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Fees</span>
                <span className="text-[10px] text-[#64748B]">Cashier Desk</span>
              </div>
            </Link>

            {showHostelShortcut && (
            <Link href="/admin/hostel" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#E0E7FF] text-[#123B5A] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <Home className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Hostel</span>
                <span className="text-[10px] text-[#64748B]">Rooms & Beds</span>
              </div>
            </Link>
            )}

            <Link href="/admin/transport" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#FEF3C7] text-[#F59E0B] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <Bus className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Transport</span>
                <span className="text-[10px] text-[#64748B]">Fleet & Routes</span>
              </div>
            </Link>

            <Link href="/admin/gate-management" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#E0E7FF] text-[#123B5A] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Gate Control</span>
                <span className="text-[10px] text-[#64748B]">Visitor Passes</span>
              </div>
            </Link>

            <Link href="/admin/events" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#FEF3C7] text-[#F5A000] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <CalendarDays className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Events</span>
                <span className="text-[10px] text-[#64748B]">Campus Venues</span>
              </div>
            </Link>

            <Link href="/admin/approvals" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] text-[#F5A000] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <CheckSquare className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Approvals</span>
                <span className="text-[10px] text-[#64748B]">Decision Center</span>
              </div>
            </Link>

            <Link href="/admin/audit-logs" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#F1F5F9] text-[#64748B] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <History className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Audit Logs</span>
                <span className="text-[10px] text-[#64748B]">Security Trail</span>
              </div>
            </Link>

            <Link href="/admin/students/import" className="group">
              <div className="p-3 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] group-hover:border-[#F5A000] group-hover:shadow-xs transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#123B5A] text-white flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#0F2942] group-hover:text-[#F5A000]">Bulk Import Students</span>
                <span className="text-[10px] text-[#475569]">CSV / Excel Onboarding</span>
              </div>
            </Link>

            <Link href="/admin/students/import?tab=history" className="group">
              <div className="p-3 rounded-xl bg-white/60 backdrop-blur-md border border-white/80 shadow-sm group-hover:border-[#F5A000]/50 group-hover:shadow-md transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#FEF3C7] text-[#F5A000] flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <Upload className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#1E293B] group-hover:text-[#F5A000]">Import History</span>
                <span className="text-[10px] text-[#64748B]">Past Import Reports</span>
              </div>
            </Link>

            <Link href="/admin/financial-dashboard" className="group">
              <div className="p-3 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] group-hover:border-[#F5A000] group-hover:shadow-xs transition-all text-center h-full flex flex-col items-center justify-center">
                <div className="w-9 h-9 rounded-lg bg-[#16A34A] text-white flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                  <Receipt className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#166534] group-hover:text-[#F5A000]">Financial Dashboard</span>
                <span className="text-[10px] text-[#166534]">PUC Fee & Expense Summary</span>
              </div>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Principal / VP Executive Governance & Academic At-Risk Watchlist */}
      {dashboardData?.executiveAnalytics && (
        <Card className="shadow-xs border-[#CBD5E1]">
          <CardHeader className="p-4 pb-2 border-b border-[#E2E8F0]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#16466C]" />
                <span>Principal / VP Executive School Health & At-Risk Monitor</span>
              </CardTitle>
              <div className="flex items-center gap-3 text-xs">
                <Link
                  href="/admin/reports?type=academics"
                  className="font-semibold text-[#16466C] hover:underline flex items-center gap-1"
                >
                  Academic Reports <ArrowRight className="w-3 h-3" />
                </Link>
                <Link
                  href="/admin/welfare"
                  className="font-semibold text-[#F5A000] hover:underline flex items-center gap-1"
                >
                  Student Welfare <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-[11px] text-[#64748B]">At-Risk Students</p>
                <p className="text-lg font-bold text-[#1E293B]">
                  {dashboardData.executiveAnalytics.kpis?.atRiskStudentsCount ?? 0}
                </p>
                <p className="text-[10px] text-red-600 font-semibold">
                  {dashboardData.executiveAnalytics.kpis?.criticalRiskCount ?? 0} critical
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-[11px] text-[#64748B]">Fee Defaulters</p>
                <p className="text-lg font-bold text-[#1E293B]">
                  {dashboardData.executiveAnalytics.kpis?.overdueFeeStudentsCount ?? 0}
                </p>
                <p className="text-[10px] text-[#64748B]">students overdue</p>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-[11px] text-[#64748B]">Open Welfare</p>
                <p className="text-lg font-bold text-[#1E293B]">
                  {dashboardData.executiveAnalytics.kpis?.openWelfareIncidentsCount ?? 0}
                </p>
                <p className="text-[10px] text-[#64748B]">health & counselling</p>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-[11px] text-[#64748B]">Library Overdue</p>
                <p className="text-lg font-bold text-[#1E293B]">
                  {dashboardData.executiveAnalytics.kpis?.libraryOverdueCount ?? 0}
                </p>
                <p className="text-[10px] text-[#64748B]">loans past due</p>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-[11px] text-[#64748B]">Low Stock Items</p>
                <p className="text-lg font-bold text-[#1E293B]">
                  {dashboardData.executiveAnalytics.kpis?.inventoryLowStockCount ?? 0}
                </p>
                <p className="text-[10px] text-[#64748B]">below minimum</p>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-[11px] text-[#64748B]">Fleet Expiry Alerts</p>
                <p className="text-lg font-bold text-[#1E293B]">
                  {dashboardData.executiveAnalytics.kpis?.transportComplianceAlertsCount ?? 0}
                </p>
                <p className="text-[10px] text-[#64748B]">within 30 days</p>
              </div>
            </div>

            {Array.isArray(dashboardData.executiveAnalytics.atRiskStudents) &&
              dashboardData.executiveAnalytics.atRiskStudents.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#475569]">
                    Priority At-Risk Students (Min Attendance{" "}
                    {dashboardData.executiveAnalytics.thresholds?.minAttendancePct ?? 75}% · Min Pass{" "}
                    {dashboardData.executiveAnalytics.thresholds?.minPassPct ?? 33}%)
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {dashboardData.executiveAnalytics.atRiskStudents.slice(0, 5).map((s: any) => (
                      <div
                        key={s.studentId}
                        className="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-[#E2E8F0] bg-white"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1E293B] truncate">
                            {s.fullName}{" "}
                            {s.className ? (
                              <span className="font-normal text-[#64748B]">
                                ({s.className}-{s.sectionName || "A"})
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-[#64748B] truncate">
                            {(s.riskReasons || []).join(" · ")}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[10px] shrink-0 ${
                            s.riskLevel === "CRITICAL"
                              ? "bg-red-50 text-red-700 border-red-200"
                              : s.riskLevel === "HIGH"
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : "bg-slate-50 text-slate-700 border-slate-200"
                          }`}
                        >
                          {s.riskLevel}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </CardContent>
        </Card>
      )}

      {/* 5. Split Section: Live Audit Stream (Left) & Pending Approvals (Right) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Live Activity Stream (7/12) */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="shadow-xs">
            <CardHeader className="p-4 pb-2 border-b border-[#E2E8F0]">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#F5A000]" />
                  <span>Recent Activity</span>
                </CardTitle>
                <Link
                  href="/admin/audit-logs"
                  className="text-xs font-bold text-[#F5A000] hover:underline flex items-center gap-1"
                >
                  View All <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="p-4">
              <div className="space-y-3">
                {loadingDashboard ? (
                  <p className="text-xs text-[#64748B] text-center py-6">
                    Loading recent activities...
                  </p>
                ) : effectiveActivities.length === 0 ? (
                  <div className="text-center py-6 space-y-1">
                    <History className="w-7 h-7 text-[#94A3B8] mx-auto opacity-60" />
                    <p className="text-xs font-semibold text-[#1E293B]">No Recent Activity</p>
                    <p className="text-[11px] text-[#64748B]">No audit events recorded for this institution yet.</p>
                  </div>
                ) : (
                  effectiveActivities.slice(0, 5).map((activity: any) => (
                    <Link
                      key={activity.id}
                      href="/admin/audit-logs"
                      className="flex items-start gap-3 p-2.5 rounded-[6px] border border-[#F1F5F9] bg-[#F8FAFC] hover:bg-white hover:border-[#123B5A]/30 transition-colors"
                    >
                      <div className="w-7 h-7 rounded-full bg-[#123B5A] text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                        {activity.user?.charAt(0) || "A"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#1E293B] truncate">
                            {activity.user}
                          </p>
                          <span className="text-[10px] text-[#94A3B8] shrink-0">
                            {activity.timestamp}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                          <span className="font-semibold text-[#1E293B]">{activity.action}</span>:{" "}
                          <span className="font-mono text-[#F5A000]">{activity.target}</span>
                        </p>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Pending Decision Queue (5/12) */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="shadow-xs">
            <CardHeader className="p-4 pb-2 border-b border-[#E2E8F0]">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-[#F5A000]" />
                  <span>Pending Approvals</span>
                </CardTitle>
                <Link
                  href="/admin/approvals"
                  className="text-xs font-bold text-[#F5A000] hover:underline flex items-center gap-1"
                >
                  Manage <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="p-4">
              <div className="space-y-3">
                {loadingApprovals ? (
                  <p className="text-xs text-[#64748B] text-center py-6">
                    Loading pending requests...
                  </p>
                ) : approvals.length === 0 ? (
                  <div className="text-center py-6 space-y-1.5">
                    <CheckCircle2 className="w-8 h-8 text-[#10B981] mx-auto opacity-70" />
                    <p className="text-xs font-bold text-[#1E293B]">All Clear!</p>
                    <p className="text-[11px] text-[#64748B]">No pending requests require administrative review.</p>
                  </div>
                ) : (
                  approvals.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <Badge variant="outline" className="text-[10px] bg-white text-[#F5A000]">
                            {req.type || "LEAVE_APPLICATION"}
                          </Badge>
                          <h4 className="text-xs font-bold text-[#1E293B] mt-1">
                            {req.title || req.student?.fullName || "Student Request"}
                          </h4>
                        </div>
                        <span className="text-[10px] text-[#94A3B8] font-mono shrink-0">
                          {new Date(req.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] line-clamp-2">
                        {req.reason || req.description || "Request submitted for administrative approval."}
                      </p>
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleQuickDecision(req.id, "REJECTED")}
                          className="h-6 px-2 text-[10px] bg-red-100 hover:bg-red-200 text-red-800"
                        >
                          <XCircle className="w-3 h-3 mr-1" />
                          Reject
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleQuickDecision(req.id, "APPROVED")}
                          className="h-6 px-2 text-[10px] bg-[#F5A000] hover:bg-[#D98E00] text-white"
                        >
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Approve
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
