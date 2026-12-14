"use client";

import React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Building2,
  Bed,
  Users,
  Wrench,
  Clock,
  CalendarCheck,
  TrendingUp,
  Building,
  DoorOpen,
  ArrowRight,
  ChevronRight,
  Activity,
} from "lucide-react";
import { WardenAssignmentPanel } from "@/components/admin/WardenAssignmentPanel";

const HOSTEL_TABS = ["overview", "blocks", "allocations", "attendance", "inout", "leave", "maintenance", "team"] as const;

export function getHostelTabsForRole(role: string): readonly (typeof HOSTEL_TABS[number])[] {
  const normalizedRole = role.trim().toUpperCase();
  return ["ADMIN", "INSTITUTION_ADMIN"].includes(normalizedRole)
    ? HOSTEL_TABS
    : HOSTEL_TABS.filter((tab) => tab !== "team");
}

interface HostelDashboardContentProps {
  auth: {
    userId: string;
    role: string;
    institutionId: string;
    fullName: string;
    email: string;
    institutionName: string;
  };
  stats: {
    totalResidents: number;
    totalBlocks: number;
    totalRooms: number;
    totalBeds: number;
    occupiedBeds: number;
    vacantBeds: number;
    occupancyRate: number;
    pendingMaintenance: number;
    todayAttendance: {
      present: number;
      absent: number;
      onLeave: number;
      total: number;
    };
  };
  blockOccupancy: Array<{
    id: string;
    name: string;
    type: string;
    totalBeds: number;
    occupiedBeds: number;
    vacantBeds: number;
    occupancyRate: number;
  }>;
  recentActivity: Array<{
    type: string;
    id: string;
    title: string;
    studentName?: string | null;
    timestamp: Date | string;
    status?: string;
  }>;
  totalAllocations: number;
}

export default function HostelDashboardContent({
  auth,
  stats,
  blockOccupancy,
  recentActivity,
  totalAllocations,
}: HostelDashboardContentProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const canManageHostelTeam = ["ADMIN", "INSTITUTION_ADMIN"].includes(auth.role.trim().toUpperCase());
  const visibleTabs = React.useMemo(() => getHostelTabsForRole(auth.role), [auth.role]);
  const queryTab = searchParams?.get("tab") || "";
  const requestedTab: typeof HOSTEL_TABS[number] = visibleTabs.some((tab) => tab === queryTab)
    ? queryTab as typeof HOSTEL_TABS[number]
    : "overview";
  const activeTab = requestedTab;
  const selectTab = (tab: string) => {
    if (!visibleTabs.some((visibleTab) => visibleTab === tab)) return;
    router.replace(tab === "overview" ? "/admin/hostel" : `/admin/hostel?tab=${tab}`, { scroll: false });
  };

  const getStatusColor = (rate: number) => {
    if (rate >= 90) return "bg-red-100 text-red-800";
    if (rate >= 75) return "bg-amber-100 text-amber-800";
    return "bg-green-100 text-green-800";
  };

  const getActivityIcon = (type: string) => {
    switch (type) {
      case "ALLOCATION":
        return <Bed className="w-4 h-4 text-[#123B5A]" />;
      case "LEAVE_REQUEST":
        return <DoorOpen className="w-4 h-4 text-[#F5A000]" />;
      case "MAINTENANCE":
        return <Wrench className="w-4 h-4 text-[#DC2626]" />;
      default:
        return <Activity className="w-4 h-4 text-[#64748B]" />;
    }
  };

  const getActivityColor = (type: string) => {
    switch (type) {
      case "ALLOCATION":
        return "bg-[#123B5A]/10 text-[#123B5A]";
      case "LEAVE_REQUEST":
        return "bg-[#F5A000]/10 text-[#F5A000]";
      case "MAINTENANCE":
        return "bg-[#DC2626]/10 text-[#DC2626]";
      default:
        return "bg-[#64748B]/10 text-[#64748B]";
    }
  };

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Hostel Management
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Manage student room allocations, bed occupancies, attendance, and hostel operations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/admin/hostel/blocks"
            className="btn btn-outline btn-sm gap-2"
          >
            <Building2 className="w-4 h-4" />
            Buildings & Rooms
          </Link>
          <Link
            href="/admin/hostel?tab=allocations"
            className="btn btn-outline btn-sm gap-2"
          >
            <Users className="w-4 h-4" />
            Allocations
          </Link>
          <Link
            href="/admin/hostel?tab=attendance"
            className="btn btn-outline btn-sm gap-2"
          >
            <CalendarCheck className="w-4 h-4" />
            Attendance
          </Link>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Bed className="w-4 h-4" />}
            onClick={() => selectTab("overview")}
          >
            Allocate Bed
          </Button>
        </div>
      </div>

      {/* User Context Bar */}
      <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-3 mb-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="text-[#64748B]">Role: <strong className="text-[#1E293B]">{auth.role}</strong></span>
          <span className="text-[#64748B]">Institution: <strong className="text-[#1E293B]">{auth.institutionName}</strong></span>
          <span className="text-[#64748B]">User: <strong className="text-[#1E293B]">{auth.fullName}</strong></span>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0] mb-6">
        {visibleTabs.map((tab) => (
          <button
            key={tab}
            onClick={() => selectTab(tab)}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === tab
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
            }`}
          >
            {tab === "overview" && <LayoutDashboard className="w-4 h-4" />}
            {tab === "blocks" && <Building2 className="w-4 h-4" />}
            {tab === "allocations" && <Users className="w-4 h-4" />}
            {tab === "attendance" && <CalendarCheck className="w-4 h-4" />}
            {tab === "inout" && <DoorOpen className="w-4 h-4" />}
            {tab === "leave" && <Clock className="w-4 h-4" />}
            {tab === "maintenance" && <Wrench className="w-4 h-4" />}
            {tab === "team" && <Building className="w-4 h-4" />}
            <span>{tab.charAt(0).toUpperCase() + tab.slice(1)}</span>
          </button>
        ))}
      </div>

      {/* Overview Tab */}
      {activeTab === "overview" && (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Total Residents</p>
                  <h3 className="text-2xl font-black text-[#1E293B] mt-1">{stats.totalResidents}</h3>
                  <p className="text-[11px] text-[#64748B] mt-0.5">Active allocations</p>
                </div>
                <div className="w-12 h-12 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                  <Users className="w-6 h-6" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Total Beds</p>
                  <h3 className="text-2xl font-black text-[#1E293B] mt-1">{stats.totalBeds}</h3>
                  <p className="text-[11px] text-[#64748B] mt-0.5">{stats.totalBlocks} blocks, {stats.totalRooms} rooms</p>
                </div>
                <div className="w-12 h-12 rounded-lg bg-[#F5A000]/10 flex items-center justify-center text-[#F5A000]">
                  <Bed className="w-6 h-6" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Occupancy Rate</p>
                  <h3 className="text-2xl font-black text-[#123B5A] mt-1">{stats.occupancyRate}%</h3>
                  <p className="text-[11px] text-[#16A34A] mt-0.5 font-medium">{stats.occupiedBeds} / {stats.totalBeds} beds occupied</p>
                </div>
                <div className="w-12 h-12 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                  <TrendingUp className="w-6 h-6" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Vacant Beds</p>
                  <h3 className="text-2xl font-black text-[#16A34A] mt-1">{stats.vacantBeds}</h3>
                  <p className="text-[11px] text-[#64748B] mt-0.5">Available for allocation</p>
                </div>
                <div className="w-12 h-12 rounded-lg bg-[#16A34A]/10 flex items-center justify-center text-[#16A34A]">
                  <Bed className="w-6 h-6" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Pending Maintenance</p>
                  <h3 className="text-2xl font-black text-[#DC2626] mt-1">{stats.pendingMaintenance}</h3>
                  <p className="text-[11px] text-[#64748B] mt-0.5">Open tickets requiring attention</p>
                </div>
                <div className="w-12 h-12 rounded-lg bg-[#DC2626]/10 flex items-center justify-center text-[#DC2626]">
                  <Wrench className="w-6 h-6" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Today's Attendance Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-6">
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Present Today</p>
                <h3 className="text-3xl font-black text-[#16A34A] mt-1">{stats.todayAttendance.present}</h3>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Absent Today</p>
                <h3 className="text-3xl font-black text-[#DC2626] mt-1">{stats.todayAttendance.absent}</h3>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">On Leave / Out Pass</p>
                <h3 className="text-3xl font-black text-[#F5A000] mt-1">{stats.todayAttendance.onLeave}</h3>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Total Marked</p>
                <h3 className="text-3xl font-black text-[#123B5A] mt-1">{stats.todayAttendance.total}</h3>
              </CardContent>
            </Card>
          </div>

          {/* Block Occupancy Overview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <Card className="border-[#E2E8F0]">
              <CardHeader className="p-4 border-b border-[#E2E8F0]">
                <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#123B5A]" />
                  Block Occupancy Overview
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4">
                {blockOccupancy.length === 0 ? (
                  <div className="text-center py-8 text-[#64748B]">
                    <Building2 className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
                    <p className="text-sm">
                      {auth.role.trim().toUpperCase() === "HOSTEL_WARDEN"
                        ? "No hostel blocks are currently assigned to you."
                        : "No hostel blocks configured yet."}
                    </p>
                    {auth.role.trim().toUpperCase() === "HOSTEL_WARDEN" ? (
                      <p className="mt-2 text-xs text-[#64748B]">
                        Ask your Institution Admin to assign you to a building or block.
                      </p>
                    ) : (
                      <Link
                        href="/admin/hostel/blocks"
                        className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#123B5A] hover:underline"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        Create your first block
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {blockOccupancy.map((block) => (
                      <div key={block.id} className="p-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] transition-colors">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              block.type === "BOYS" ? "bg-blue-100 text-blue-800"
                              : block.type === "GIRLS" ? "bg-pink-100 text-pink-800"
                              : "bg-gray-100 text-gray-800"
                            }`}>
                              {block.type}
                            </span>
                            <span className="font-semibold text-[#1E293B]">{block.name}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-xs font-bold ${getStatusColor(block.occupancyRate)}`}>
                            {block.occupancyRate}% Full
                          </span>
                        </div>
                        <div className="flex items-center gap-4 text-xs">
                          <span className="text-[#16A34A] font-medium">{block.occupiedBeds} occupied</span>
                          <span className="text-[#64748B]">{block.vacantBeds} vacant</span>
                          <span className="text-[#94A3B8]">of {block.totalBeds} total</span>
                        </div>
                        <div className="mt-2 h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#123B5A] to-[#14B8A6] transition-all duration-500"
                            style={{ width: `${block.occupancyRate}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Recent Activity */}
            <Card className="border-[#E2E8F0]">
              <CardHeader className="p-4 border-b border-[#E2E8F0]">
                <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#F5A000]" />
                  Recent Activity
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4">
                {recentActivity.length === 0 ? (
                  <div className="text-center py-8 text-[#64748B]">
                    <Activity className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
                    <p className="text-sm">No recent activity.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {recentActivity.slice(0, 8).map((activity, index) => (
                      <Link
                        key={activity.id || index}
                        href={
                          activity.type === "ALLOCATION"
                            ? "/admin/hostel?tab=allocations"
                            : activity.type === "LEAVE_REQUEST"
                            ? "/admin/hostel?tab=leave"
                            : "/admin/hostel?tab=maintenance"
                        }
                        className="flex items-center gap-3 p-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] transition-colors group"
                      >
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${getActivityColor(activity.type)}`}>
                          {getActivityIcon(activity.type)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[#1E293B] truncate">{activity.title}</p>
                          <p className="text-xs text-[#64748B] flex items-center gap-2">
                            {activity.studentName && (
                              <span className="font-medium text-[#1E293B]">{activity.studentName}</span>
                            )}
                            <span className="text-[#94A3B8]">
                              {new Date(activity.timestamp).toLocaleDateString()} at {new Date(activity.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </p>
                        </div>
                        {activity.status && (
                          <Badge variant={
                            activity.status === "PENDING" ? "warning"
                            : activity.status === "APPROVED" ? "success"
                            : activity.status === "REJECTED" ? "destructive"
                            : "default"
                          } className="text-[10px]">
                            {activity.status}
                          </Badge>
                        )}
                        <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#123B5A] transition-colors" />
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Quick Actions */}
          <Card className="border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#123B5A]" />
                Quick Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Link
                  href="/admin/hostel?tab=allocations"
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#123B5A] hover:bg-[#123B5A]/5 transition-all group"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A] group-hover:bg-[#123B5A] group-hover:text-white transition-colors">
                    <Bed className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-[#1E293B] mt-3">Allocate Bed</p>
                  <p className="text-xs text-[#64748B] mt-1">Assign student to available bed</p>
                </Link>
                <Link
                  href="/admin/hostel?tab=attendance"
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#16A34A] hover:bg-[#16A34A]/5 transition-all group"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#16A34A]/10 flex items-center justify-center text-[#16A34A] group-hover:bg-[#16A34A] group-hover:text-white transition-colors">
                    <CalendarCheck className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-[#1E293B] mt-3">Mark Attendance</p>
                  <p className="text-xs text-[#64748B] mt-1">Record daily hostel attendance</p>
                </Link>
                <Link
                  href="/admin/hostel?tab=inout"
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#F5A000] hover:bg-[#F5A000]/5 transition-all group"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#F5A000]/10 flex items-center justify-center text-[#F5A000] group-hover:bg-[#F5A000] group-hover:text-white transition-colors">
                    <DoorOpen className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-[#1E293B] mt-3">Student In/Out</p>
                  <p className="text-xs text-[#64748B] mt-1">Record entry/exit movements</p>
                </Link>
                <Link
                  href="/admin/hostel?tab=leave"
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#8B5CF6] hover:bg-[#8B5CF6]/5 transition-all group"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#8B5CF6]/10 flex items-center justify-center text-[#8B5CF6] group-hover:bg-[#8B5CF6] group-hover:text-white transition-colors">
                    <Clock className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-[#1E293B] mt-3">Leave Requests</p>
                  <p className="text-xs text-[#64748B] mt-1">Review & approve leave requests</p>
                </Link>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {activeTab === "team" && canManageHostelTeam && <WardenAssignmentPanel />}

      {/* Placeholder for other tabs - they will be implemented as separate pages */}
      {activeTab !== "overview" && activeTab !== "team" && (
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-12 text-center">
            <Building2 className="w-16 h-16 mx-auto mb-4 text-[#CBD5E1]" />
            <h3 className="text-lg font-bold text-[#1E293B] mb-2">
              {activeTab.charAt(0).toUpperCase() + activeTab.slice(1)} Module
            </h3>
            <p className="text-sm text-[#64748B] mb-4">
              This module is being implemented. Navigate to the dedicated page for full functionality.
            </p>
            <div className="flex items-center justify-center gap-4">
              {activeTab === "blocks" && (
                <Link href="/admin/hostel/blocks" className="btn btn-primary">
                  <Building2 className="w-4 h-4 mr-2" />
                  Go to Buildings & Rooms
                </Link>
              )}
              {activeTab === "allocations" && (
                <Link href="/admin/hostel?tab=allocations" className="btn btn-primary">
                  <Users className="w-4 h-4 mr-2" />
                  Go to Allocations
                </Link>
              )}
              {activeTab === "attendance" && (
                <Link href="/admin/hostel?tab=attendance" className="btn btn-primary">
                  <CalendarCheck className="w-4 h-4 mr-2" />
                  Go to Attendance
                </Link>
              )}
              {activeTab === "inout" && (
                <Link href="/admin/hostel?tab=inout" className="btn btn-primary">
                  <DoorOpen className="w-4 h-4 mr-2" />
                  Go to Student In/Out
                </Link>
              )}
              {activeTab === "leave" && (
                <Link href="/admin/hostel?tab=leave" className="btn btn-primary">
                  <Clock className="w-4 h-4 mr-2" />
                  Go to Leave Requests
                </Link>
              )}
              {activeTab === "maintenance" && (
                <Link href="/admin/hostel?tab=maintenance" className="btn btn-primary">
                  <Wrench className="w-4 h-4 mr-2" />
                  Go to Maintenance
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Need to import LayoutDashboard
import { LayoutDashboard } from "lucide-react";
