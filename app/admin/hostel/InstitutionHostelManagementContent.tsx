"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity, Bed, Building2, CalendarCheck, Clock3, DoorOpen,
  LayoutDashboard, RefreshCw, Users, Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { WardenAssignmentPanel } from "@/components/admin/WardenAssignmentPanel";
import { HostelUnavailableState } from "@/components/hostel/HostelUnavailableState";
import BuildingsContent from "./blocks/BuildingsContent";
import AttendanceContent from "./attendance/AttendanceContent";
import InOutContent from "./inout/InOutContent";
import LeaveContent from "./leave/LeaveContent";
import MaintenanceContent from "./maintenance/MaintenanceContent";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "buildings", label: "Buildings & Rooms", icon: Building2 },
  { id: "allocations", label: "Allocations", icon: Users },
  { id: "attendance", label: "Attendance", icon: CalendarCheck },
  { id: "inout", label: "In/Out Register", icon: DoorOpen },
  { id: "leave", label: "Leave Management", icon: Clock3 },
  { id: "maintenance", label: "Maintenance", icon: Wrench },
  { id: "team", label: "Department Team", icon: Users },
] as const;

type TabId = (typeof TABS)[number]["id"];
type AdminAuth = { userId: string; role: string; institutionId: string; fullName: string; email: string; institutionName: string };
type Block = {
  id: string; name: string; type: string; description?: string | null; isActive?: boolean;
  createdAt: Date | string; rooms: Array<{ id: string; roomNumber: string; floor?: number | null; capacity: number; status?: string; beds: Array<{ id: string; bedNumber: string; status: string; student?: { id: string; fullName: string | null; rollNumber?: string | null; admissionNumber?: string | null } | null }> }>;
  warden?: { id: string; fullName: string | null; email: string; phone?: string | null } | null;
};
type Allocation = { id: string; studentId: string; student?: { id: string; fullName: string | null; rollNumber?: string | null; admissionNumber?: string | null } | null; bedId?: string | null; roomId?: string | null; status?: string | null; allocatedDate: Date | string; vacatedDate?: Date | string | null; hostelName?: string | null; roomNumber?: string | null; bedNumber?: string | null };
type Occupancy = { id: string; name: string; type: string; totalBeds: number; occupiedBeds: number; vacantBeds: number; occupancyRate: number };

interface Props {
  auth: AdminAuth;
  stats: { totalResidents: number; totalBlocks: number; totalRooms: number; totalBeds: number; occupiedBeds: number; vacantBeds: number; occupancyRate: number; pendingMaintenance: number; todayAttendance: { present: number; absent: number; onLeave: number; total: number } };
  blocks: Array<Awaited<ReturnType<typeof import("@/lib/services/institution-admin.service").getHostelBlocks>>[number] & { _count: { rooms: number } }>;
  rawBlocks: Block[];
  blockOccupancy: Occupancy[];
  allocations: Allocation[];
  attendance: Array<{
    id: string; studentId: string; student: { id: string; fullName: string | null; studentId: string };
    blockId?: string | null; block?: { name: string; type?: string } | null; roomId?: string | null;
    room?: { roomNumber: string; floor?: number | null } | null; bedId?: string | null;
    bed?: { bedNumber: string } | null; status: string; markedBy?: { fullName: string } | null;
    markedAt?: Date | string; notes?: string | null;
  }>;
  leaveRequests: Array<{
    id: string; studentId: string; student: { id: string; fullName: string; studentId: string };
    leaveType: string; startDate: Date | string; endDate: Date | string; totalDays: number;
    reason: string; destination?: string; contactPhone?: string; status: string; submittedAt: Date | string;
    reviewedAt?: Date; reviewNotes?: string;
  }>;
  tickets: Array<{
    id: string; ticketNumber: string; title: string; description: string; category: string; priority: string;
    status: string; blockId?: string | null; block?: { name: string; type?: string } | null;
    roomId?: string | null; room?: { roomNumber: string; floor?: number | null } | null;
    bedId?: string | null; bed?: { bedNumber: string } | null; reportedById: string;
    reportedBy: { fullName: string; studentId?: string; email?: string }; assignedToId?: string | null;
    assignedTo?: { fullName: string; email?: string } | null; estimatedCost?: number | null;
    actualCost?: number | null; images?: Array<{ id: string; url: string; caption?: string }>;
    createdAt: Date | string; updatedAt: Date | string; resolvedAt?: Date | string | null;
    closedAt?: Date | string | null; resolutionNotes?: string | null;
  }>;
  logs: Array<{
    id: string; studentId: string; student: { id: string; fullName: string; studentId: string };
    type: "ENTRY" | "EXIT"; gateId: string; gate: { name: string; location: string };
    timestamp: Date | string; verifiedBy?: { fullName: string }; status: "VERIFIED" | "PENDING" | "REJECTED";
  }>;
  schemaErrors?: {
    infrastructure?: string | null;
    attendance?: string | null;
    leave?: string | null;
    maintenance?: string | null;
  };
}

function Panel({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
    <header className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
      <h2 className="text-sm font-bold text-[#1E293B]">{title}</h2>{action}
    </header><div className="p-5">{children}</div>
  </section>;
}

function EmptyState({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-8 text-center text-sm text-[#64748B]">{text}</p>;
}

export default function InstitutionHostelManagementContent(props: Props) {
  const { auth, stats, blocks, rawBlocks, blockOccupancy, allocations, attendance, leaveRequests, tickets, logs, schemaErrors } = props;
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspaceTopRef = React.useRef<HTMLDivElement | null>(null);
  const [transferTargets, setTransferTargets] = React.useState<Record<string, string>>({});
  const [allocationError, setAllocationError] = React.useState<string | null>(null);
  const [allocationStatusFilter, setAllocationStatusFilter] = React.useState<"ACTIVE" | "HISTORY" | "ALL">("ACTIVE");
  const [showOccupancyReport, setShowOccupancyReport] = React.useState(false);
  const [isRefreshing, startRefreshTransition] = React.useTransition();
  const urlTab = searchParams.get("tab") as TabId | null;
  const urlMetric = searchParams.get("metric") || "";
  const urlQuery = searchParams.get("q") || "";
  const urlMaintenanceStatus = searchParams.get("maintenanceStatus") || "";
  const searchKey = searchParams.toString();
  const [prevSearchKey, setPrevSearchKey] = React.useState(searchKey);
  const [expectedSearchKey, setExpectedSearchKey] = React.useState<string | null>(null);
  const resolvedUrlTab = urlTab && TABS.some((tab) => tab.id === urlTab) ? urlTab : "overview";
  const [activeTab, setActiveTab] = React.useState<TabId>(resolvedUrlTab);
  const [metric, setMetric] = React.useState<string>(urlMetric);
  const [allocationSearch, setAllocationSearch] = React.useState<string>(urlQuery);
  const [maintenanceStatus, setMaintenanceStatus] = React.useState<string>(urlMaintenanceStatus);

  if (searchKey !== prevSearchKey) {
    setPrevSearchKey(searchKey);
    if (expectedSearchKey !== null) {
      if (searchKey === expectedSearchKey) {
        setExpectedSearchKey(null);
      }
    } else {
      if (activeTab !== resolvedUrlTab) setActiveTab(resolvedUrlTab);
      if (metric !== urlMetric) setMetric(urlMetric);
      if (allocationSearch !== urlQuery) setAllocationSearch(urlQuery);
      if (maintenanceStatus !== urlMaintenanceStatus) setMaintenanceStatus(urlMaintenanceStatus);
    }
  }

  const canManageTeam = ["ADMIN", "INSTITUTION_ADMIN"].includes(auth.role.trim().toUpperCase());
  const currentAllocations = allocations.filter((allocation) => (allocation.status || "ACTIVE") === "ACTIVE");
  const historicalAllocations = allocations.filter((allocation) => (allocation.status || "ACTIVE") !== "ACTIVE");
  const scopedStatusAllocations =
    allocationStatusFilter === "ACTIVE"
      ? currentAllocations
      : allocationStatusFilter === "HISTORY"
        ? historicalAllocations
        : allocations;
  const occupiedBedIds = new Set(rawBlocks.flatMap((block) => block.rooms.flatMap((room) => room.beds.filter((bed) => bed.status === "OCCUPIED").map((bed) => bed.id))));
  const occupiedAllocations = currentAllocations.filter((allocation) => Boolean(allocation.bedId && occupiedBedIds.has(allocation.bedId)));
  const vacantBeds = rawBlocks.flatMap((block) => block.rooms.flatMap((room) => room.beds.filter((bed) => bed.status === "VACANT").map((bed) => ({ ...bed, block, room }))));
  const getAllocationLocation = (allocation: Allocation) => {
    const bedLocation = allocation.bedId
      ? rawBlocks.flatMap((block) => block.rooms.flatMap((room) => room.beds.map((bed) => ({ block, room, bed })))).find(({ bed }) => bed.id === allocation.bedId)
      : undefined;
    const roomLocation = !bedLocation && allocation.roomId
      ? rawBlocks.flatMap((block) => block.rooms.map((room) => ({ block, room }))).find(({ room }) => room.id === allocation.roomId)
      : undefined;
    return {
      building: allocation.hostelName || bedLocation?.block.name || roomLocation?.block.name || "—",
      room: allocation.roomNumber || bedLocation?.room.roomNumber || roomLocation?.room.roomNumber || "—",
      bed: allocation.bedNumber || bedLocation?.bed.bedNumber || "—",
    };
  };

  const bringWorkspaceIntoView = React.useCallback(() => {
    const node = workspaceTopRef.current;
    if (!node) return;
    const scrollContainer = node.closest("main");
    if (scrollContainer && typeof scrollContainer.scrollTo === "function") {
      scrollContainer.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    if (typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "start", behavior: "auto" });
    }
  }, []);

  const syncUrlParams = React.useCallback(
    (mutate: (params: URLSearchParams) => void, historyMode: "push" | "replace" = "replace") => {
      if (typeof window === "undefined") return;
      const current = `${window.location.pathname}${window.location.search}`;
      const params = new URLSearchParams(window.location.search);
      mutate(params);
      const query = params.toString();
      setExpectedSearchKey(query);
      const nextUrl = query ? `/admin/hostel?${query}` : "/admin/hostel";
      if (nextUrl === current) return;
      if (historyMode === "push") {
        window.history.pushState(window.history.state, "", nextUrl);
      } else {
        window.history.replaceState(window.history.state, "", nextUrl);
      }
    },
    [],
  );

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const nextRawTab = params.get("tab") as TabId | null;
      const nextTab: TabId = nextRawTab && TABS.some((tab) => tab.id === nextRawTab) ? nextRawTab : "overview";
      setExpectedSearchKey(null);
      setPrevSearchKey(params.toString());
      setActiveTab(nextTab);
      setMetric(params.get("metric") || "");
      setAllocationSearch(params.get("q") || "");
      setMaintenanceStatus(params.get("maintenanceStatus") || "");
      bringWorkspaceIntoView();
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [bringWorkspaceIntoView]);

  const navigate = (tab: TabId, selectedMetric = "") => {
    setActiveTab(tab);
    setMetric(selectedMetric);
    if (tab !== "maintenance") {
      setMaintenanceStatus("");
    }
    syncUrlParams((params) => {
      if (tab === "overview") params.delete("tab");
      else params.set("tab", tab);
      if (selectedMetric) params.set("metric", selectedMetric);
      else params.delete("metric");
      if (tab !== "maintenance") params.delete("maintenanceStatus");
    }, "push");
    bringWorkspaceIntoView();
  };

  const infraUnavailable = Boolean(schemaErrors?.infrastructure);
  const leaveUnavailable = Boolean(schemaErrors?.leave);
  const maintenanceUnavailable = Boolean(schemaErrors?.maintenance);

  const cards = [
    {
      id: "buildings",
      label: "Total Buildings",
      value: infraUnavailable ? "—" : stats.totalBlocks,
      icon: <Building2 className="h-5 w-5" />,
      accent: "navy" as const,
      description: infraUnavailable ? "Building table unavailable" : "Institution-wide buildings",
      tab: "buildings" as const,
    },
    {
      id: "rooms",
      label: "Total Rooms",
      value: infraUnavailable ? "—" : stats.totalRooms,
      icon: <DoorOpen className="h-5 w-5" />,
      accent: "purple" as const,
      description: infraUnavailable ? "Room table unavailable" : "Configured hostel rooms",
      tab: "buildings" as const,
    },
    {
      id: "occupied",
      label: "Occupied Beds",
      value: infraUnavailable ? "—" : stats.occupiedBeds,
      icon: <Bed className="h-5 w-5" />,
      accent: "green" as const,
      description: infraUnavailable ? "Bed table unavailable" : "Beds currently occupied",
      tab: "allocations" as const,
    },
    {
      id: "residents",
      label: "Active Residents",
      value: stats.totalResidents,
      icon: <Users className="h-5 w-5" />,
      accent: "teal" as const,
      description: "Students with active allocations",
      tab: "allocations" as const,
    },
  ];

  const filteredAllocations = (metric === "occupied" ? occupiedAllocations : scopedStatusAllocations).filter((allocation) => {
    const q = allocationSearch.trim().toLowerCase();
    const location = getAllocationLocation(allocation);
    return !q || `${allocation.student?.fullName || ""} ${allocation.student?.rollNumber || ""} ${allocation.student?.admissionNumber || ""} ${location.building} ${location.room} ${location.bed}`.toLowerCase().includes(q);
  });

  async function allocationAction(allocationId: string, method: "DELETE" | "PUT", newBedId?: string) {
    setAllocationError(null);
    const response = await fetch(method === "DELETE" ? `/api/admin/hostel/allocations?allocationId=${encodeURIComponent(allocationId)}` : "/api/admin/hostel/allocations", {
      method,
      ...(method === "PUT" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ allocationId, newBedId }) } : {}),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      setAllocationError(result?.error || "The allocation could not be updated.");
      return;
    }
    startRefreshTransition(() => {
      router.refresh();
    });
  }

  return <div ref={workspaceTopRef} className="space-y-6">
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
      <div>
        <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">Hostel Management</h1>
        <p className="mt-1 text-sm text-[#64748B]">Manage hostel buildings, rooms, beds, student allocations, and daily operations.</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isRefreshing}
          onClick={() => startRefreshTransition(() => router.refresh())}
          className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5 whitespace-nowrap"
        >
          <RefreshCw className={`h-4 w-4 shrink-0 ${isRefreshing ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>{isRefreshing ? "Refreshing…" : "Refresh Data"}</span>
        </Button>
      </div>
    </div>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
      {cards.map((card) => <InteractiveSummaryCard key={card.id} label={card.label} value={card.value} icon={card.icon} accent={card.accent} description={card.description} selected={metric === card.id} ariaLabel={`${card.label}: ${card.value}. Open ${card.tab}`} onClick={() => navigate(card.tab, metric === card.id ? "" : card.id)} preventTextSelection />)}
    </div>

    <nav aria-label="Hostel management sections" className="flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]">
      {TABS.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => navigate(id)} aria-current={activeTab === id ? "page" : undefined} className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${activeTab === id ? "bg-[#123B5A] text-white shadow-xs" : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"}`}><Icon className="h-3.5 w-3.5 shrink-0" /><span>{label}</span></button>)}
    </nav>

    {activeTab === "overview" && <div className="space-y-5">
      <Panel title="Occupancy summary by building" action={!infraUnavailable ? <button type="button" aria-expanded={showOccupancyReport} onClick={() => setShowOccupancyReport((visible) => !visible)} className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] cursor-pointer">{showOccupancyReport ? "Hide details" : "View details"}</button> : undefined}>
        {infraUnavailable ? <HostelUnavailableState compact variant="database" title="Building Occupancy Unavailable" description={schemaErrors?.infrastructure || "Hostel building, room, and bed tables are not installed on this database."} /> : blockOccupancy.length ? <div className="space-y-3">{blockOccupancy.map((building) => <div key={building.id} className="rounded-lg border border-[#E2E8F0] p-3.5"><div className="flex items-center justify-between gap-3"><span className="text-sm font-semibold text-[#1E293B]">{building.name}</span><span className="text-xs font-bold text-[#123B5A]">{building.occupancyRate}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#123B5A]" style={{ width: `${Math.min(100, Math.max(0, building.occupancyRate))}%` }} /></div><p className="mt-1.5 text-xs text-[#64748B]">{building.occupiedBeds} occupied of {building.totalBeds} beds · {building.vacantBeds} available</p></div>)}</div> : <EmptyState text="No hostel buildings have been configured." />}
        {!infraUnavailable && showOccupancyReport && <div className="mt-5 border-t border-[#E2E8F0] pt-4"><div className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><ReportValue label="Total Beds" value={stats.totalBeds} /><ReportValue label="Vacant Beds" value={stats.vacantBeds} /><ReportValue label="Occupancy Rate" value={`${stats.occupancyRate}%`} /><ReportValue label="Pending Maintenance" value={maintenanceUnavailable ? "—" : stats.pendingMaintenance} /></div><div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead className="bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#64748B]"><tr><th className="px-3 py-2.5">Building</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5">Occupied</th><th className="px-3 py-2.5">Vacant</th><th className="px-3 py-2.5">Occupancy</th></tr></thead><tbody className="divide-y divide-[#F1F5F9]">{blockOccupancy.map((building) => <tr key={building.id}><td className="px-3 py-2.5 font-medium text-[#1E293B]">{building.name}</td><td className="px-3 py-2.5 text-[#475569]">{building.type}</td><td className="px-3 py-2.5">{building.occupiedBeds}</td><td className="px-3 py-2.5">{building.vacantBeds}</td><td className="px-3 py-2.5 font-semibold text-[#123B5A]">{building.occupancyRate}%</td></tr>)}</tbody></table></div></div>}
      </Panel>
      <div className="grid gap-5 xl:grid-cols-3">
        <Panel title="Recent student allocations">
          {allocations.length ? <div className="divide-y divide-[#F1F5F9]">{allocations.slice(0, 5).map((item) => { const place = getAllocationLocation(item); return <div key={item.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-[#1E293B]">{item.student?.fullName || "Student record"}</p><p className="text-xs text-[#64748B]">{place.building} · Room {place.room} · Bed {place.bed}</p></div><span className="shrink-0 text-xs text-[#64748B]">{new Date(item.allocatedDate).toLocaleDateString()}</span></div>; })}</div> : <EmptyState text="No student allocation history is available." />}
        </Panel>
        <Panel title={leaveUnavailable ? "Pending hostel leave requests (—)" : `Pending hostel leave requests (${leaveRequests.length})`}>
          {leaveUnavailable ? <HostelUnavailableState compact variant="database" title="Leave Requests Unavailable" description={schemaErrors?.leave || "Hostel leave tables are not installed on this database."} /> : leaveRequests.length ? leaveRequests.slice(0, 5).map((item) => <p key={item.id} className="border-b border-[#F1F5F9] py-2.5 text-sm text-[#1E293B] last:border-b-0">{item.student.fullName} <span className="text-[#64748B]">· {item.leaveType}</span></p>) : <EmptyState text="There are no pending hostel leave requests." />}
        </Panel>
        <Panel title={maintenanceUnavailable ? "Pending maintenance requests (—)" : `Pending maintenance requests (${stats.pendingMaintenance})`}>
          {maintenanceUnavailable ? <HostelUnavailableState compact variant="database" title="Maintenance Tickets Unavailable" description={schemaErrors?.maintenance || "Hostel maintenance tables are not installed on this database."} /> : tickets.filter((item) => ["OPEN", "ASSIGNED", "IN_PROGRESS"].includes(item.status)).length ? tickets.filter((item) => ["OPEN", "ASSIGNED", "IN_PROGRESS"].includes(item.status)).slice(0, 5).map((item) => <p key={item.id} className="border-b border-[#F1F5F9] py-2.5 text-sm text-[#1E293B] last:border-b-0">{item.title} <span className="text-[#64748B]">· {item.priority} · {item.status.replaceAll("_", " ")}</span></p>) : <EmptyState text="No pending maintenance requests were found in the loaded records." />}
        </Panel>
      </div>
    </div>}

    {activeTab === "buildings" && <div className="space-y-5">
      {metric === "rooms" && !infraUnavailable && <Panel title={`Rooms directory (${stats.totalRooms})`}>
        {rawBlocks.some((block) => block.rooms.length) ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#64748B]"><tr><th className="px-3 py-3">Building</th><th className="px-3 py-3">Room</th><th className="px-3 py-3">Floor</th><th className="px-3 py-3">Capacity</th><th className="px-3 py-3">Occupied Beds</th></tr></thead><tbody className="divide-y divide-[#F1F5F9]">{rawBlocks.flatMap((block) => block.rooms.map((room) => <tr key={room.id}><td className="px-3 py-3 font-medium text-[#1E293B]">{block.name}</td><td className="px-3 py-3">{room.roomNumber}</td><td className="px-3 py-3">{room.floor ?? "—"}</td><td className="px-3 py-3">{room.capacity}</td><td className="px-3 py-3">{room.beds.filter((bed) => bed.status === "OCCUPIED").length} / {room.beds.length}</td></tr>))}</tbody></table></div> : <EmptyState text="No hostel rooms are available yet." />}
      </Panel>}
      <BuildingsContent embedded initialError={schemaErrors?.infrastructure} auth={auth} blocks={blocks} blockOccupancy={blockOccupancy} />
    </div>}

    {activeTab === "allocations" && <Panel title={metric === "occupied" ? "Occupied bed allocations" : "Student allocation directory"} action={<span className="text-xs font-medium text-[#64748B]">{filteredAllocations.length} {metric === "occupied" ? "occupied-bed allocations" : allocationStatusFilter === "HISTORY" ? "past allocations" : allocationStatusFilter === "ALL" ? "total allocations" : "active allocations"}</span>}>
      {allocationError && <div role="alert" className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">{allocationError}</div>}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <input aria-label="Search allocations" value={allocationSearch} onChange={(event) => { const next = event.target.value; setAllocationSearch(next); syncUrlParams((params) => { if (next) params.set("q", next); else params.delete("q"); }); }} placeholder="Search student, building or room" className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-xs sm:max-w-sm" />
          {!metric && (
            <select aria-label="Filter allocation status" value={allocationStatusFilter} onChange={(event) => setAllocationStatusFilter(event.target.value as "ACTIVE" | "HISTORY" | "ALL")} className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#1E293B]">
              <option value="ACTIVE">Active ({currentAllocations.length})</option>
              <option value="HISTORY">Vacated / History ({historicalAllocations.length})</option>
              <option value="ALL">All Records ({allocations.length})</option>
            </select>
          )}
        </div>
        {metric && <button type="button" onClick={() => navigate("allocations")} className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] cursor-pointer">Clear card filter</button>}
      </div>
      <div className="overflow-x-auto"><table className="w-full min-w-[940px] table-fixed text-left text-sm"><thead className="bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#64748B]"><tr><th className="w-[22%] px-3 py-3">Student</th><th className="w-[23%] px-3 py-3">Building / Room / Bed</th><th className="w-[16%] px-3 py-3">Allocated</th><th className="w-[14%] px-3 py-3">Status</th><th className="w-[25%] px-3 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-[#F1F5F9]">{filteredAllocations.map((item) => { const place = getAllocationLocation(item); const isActiveAlloc = (item.status || "ACTIVE") === "ACTIVE"; return <tr key={item.id} className="align-middle hover:bg-[#F8FAFC]"><td className="px-3 py-3"><p className="truncate font-medium text-[#1E293B]">{item.student?.fullName || "Student record"}</p><p className="text-xs text-[#64748B]">{item.student?.admissionNumber || item.student?.rollNumber || item.studentId}</p></td><td className="px-3 py-3 text-[#475569]">{place.building} / {place.room} / {place.bed}</td><td className="px-3 py-3 text-[#64748B]">{new Date(item.allocatedDate).toLocaleDateString()}{item.vacatedDate ? ` · Vacated ${new Date(item.vacatedDate).toLocaleDateString()}` : ""}</td><td className="px-3 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${isActiveAlloc ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{item.status || "ACTIVE"}</span></td><td className="px-3 py-3">{isActiveAlloc ? <div className="flex items-center justify-end gap-2">{vacantBeds.length > 0 && <><select aria-label={`Select a destination bed for ${item.student?.fullName || "student"}`} value={transferTargets[item.id] || ""} className="h-8 max-w-40 rounded-md border border-[#CBD5E1] bg-white px-2 text-xs" onChange={(event) => setTransferTargets((current) => ({ ...current, [item.id]: event.target.value }))}><option value="">Transfer bed…</option>{vacantBeds.map(({ id, bedNumber, room, block }) => <option key={id} value={id}>{block.name} · {room.roomNumber} · {bedNumber}</option>)}</select><button type="button" disabled={!transferTargets[item.id]} onClick={() => { const target = transferTargets[item.id]; if (target && window.confirm(`Transfer ${item.student?.fullName || "this student"} to the selected bed?`)) void allocationAction(item.id, "PUT", target); }} className="h-8 rounded-md border border-[#CBD5E1] px-3 text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50">Transfer</button></>}<button type="button" onClick={() => { if (window.confirm(`Vacate the hostel bed assigned to ${item.student?.fullName || "this student"}? The allocation history will be retained.`)) void allocationAction(item.id, "DELETE"); }} className="h-8 rounded-md border border-rose-200 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50">Vacate</button></div> : <span className="block text-right text-xs text-[#94A3B8]">Historical</span>}</td></tr>; })}{filteredAllocations.length === 0 && <tr><td colSpan={5} className="px-3 py-10"><EmptyState text={metric === "occupied" ? "No active allocations are linked to occupied beds." : "No hostel allocations match this filter."} /></td></tr>}</tbody></table></div>
    </Panel>}

    {activeTab === "attendance" && <AttendanceContent embedded initialError={schemaErrors?.attendance} auth={auth} blocks={blocks} attendance={attendance} />}
    {activeTab === "inout" && <div className="space-y-4"><p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">This register contains institution-wide campus movement records. The current data source does not identify hostel-only check-ins or check-outs.</p><InOutContent embedded auth={auth} blocks={blocks} logs={logs} /></div>}
    {activeTab === "leave" && <LeaveContent embedded initialError={schemaErrors?.leave} auth={auth} blocks={blocks} leaveRequests={leaveRequests} />}
    {activeTab === "maintenance" && <MaintenanceContent embedded initialError={schemaErrors?.maintenance} key={maintenanceStatus || "default"} initialStatusFilter={maintenanceStatus === "pending" ? "PENDING" : "OPEN"} auth={auth} blocks={blocks} tickets={tickets} />}
    {activeTab === "team" && (canManageTeam ? <WardenAssignmentPanel /> : <Panel title="Department Team & Warden Management"><EmptyState text="Your role can view hostel operations but cannot manage team assignments." /></Panel>)}
    <footer className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[#64748B]"><span>Data scoped to {auth.institutionName}.</span><button type="button" disabled={isRefreshing} onClick={() => startRefreshTransition(() => router.refresh())} className="inline-flex items-center gap-1.5 font-semibold text-[#475569] hover:text-[#1E293B] cursor-pointer"><Activity className="h-3.5 w-3.5" />{isRefreshing ? "Refreshing…" : "Refresh data"}</button></footer>
  </div>;
}

function ReportValue({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-xl font-bold text-slate-900">{value}</p></div>;
}
