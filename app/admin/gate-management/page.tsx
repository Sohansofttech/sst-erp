"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  AlertCircle,
  Building,
  Car,
  ClipboardList,
  Clock,
  Download,
  Edit2,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  UserMinus,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { useInstitution } from "@/lib/store";

type SecurityRole = "SECURITY_SUPERVISOR" | "SECURITY_GUARD";
type GateTab =
  | "overview"
  | "visitors"
  | "student_logs"
  | "security_staff"
  | "checkpoints"
  | "reports";
type GateCardKey = "on_campus" | "checkins" | "checkouts" | "checkpoints" | "personnel";

const ALLOWED_TABS: readonly GateTab[] = [
  "overview",
  "visitors",
  "student_logs",
  "security_staff",
  "checkpoints",
  "reports",
];

function isGateTab(value: string | null): value is GateTab {
  return Boolean(value && (ALLOWED_TABS as readonly string[]).includes(value));
}

function getTodayIstKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function toIstDateKey(value?: string | Date | null): string | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

function csvEscape(value: unknown): string {
  let str = String(value ?? "");
  const trimmedStart = str.replace(/^[\s\u0000-\u001F\u007F]+/, "");
  if (/^[=+\-@]/.test(trimmedStart)) {
    str = `'${str}`;
  }
  return `"${str.replaceAll('"', '""')}"`;
}

interface SecurityStaffMember {
  id: string;
  email: string;
  fullName: string | null;
  role: SecurityRole;
  isActive: boolean;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

interface GateCheckpoint {
  id: string;
  name: string;
  code: string;
  location: string;
  gateType: "MAIN" | "PEDESTRIAN" | "HOSTEL" | "VEHICLE" | "SERVICE";
  status: "ACTIVE" | "INACTIVE";
  updatedAt: string;
}

interface OverviewPayload {
  istDate: string;
  summary: {
    currentlyOnCampus: number;
    visitorCheckInsToday: number;
    visitorCheckOutsToday: number;
    studentEntriesToday: number;
    studentExitsToday: number;
    totalCheckInsToday: number;
    totalCheckOutsToday: number;
    activeCheckpoints: number;
    totalCheckpoints: number;
    totalSecurityPersonnel: number;
    activeSecurityPersonnel: number;
    supervisors: number;
    guards: number;
  };
  checkpoints: GateCheckpoint[];
  recentVisitors: any[];
  recentStudentLogs: any[];
}

interface GateReportsPayload {
  startDate: string;
  endDate: string;
  visitors: any[];
  studentLogs: any[];
  auditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    newValuesJson?: string | null;
    createdAt: string;
  }>;
  gateBreakdown: Array<{
    gateName: string;
    visitorEntries: number;
    visitorExits: number;
    studentEntries: number;
    studentExits: number;
  }>;
}

export default function GateManagementPage() {
  const searchParams = useSearchParams();
  const { students } = useInstitution();
  const workspaceTopRef = useRef<HTMLDivElement | null>(null);
  const [directoryStudents, setDirectoryStudents] = useState<any[]>([]);
  const availableStudents = directoryStudents.length > 0 ? directoryStudents : students;

  const urlTab = searchParams.get("tab");
  const resolvedUrlTab: GateTab = isGateTab(urlTab) ? urlTab : "overview";
  const searchKey = searchParams.toString();
  const [prevSearchKey, setPrevSearchKey] = useState(searchKey);
  const [expectedSearchKey, setExpectedSearchKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<GateTab>(resolvedUrlTab);
  const [selectedCard, setSelectedCard] = useState<GateCardKey | null>(null);

  if (searchKey !== prevSearchKey) {
    setPrevSearchKey(searchKey);
    if (expectedSearchKey !== null) {
      if (searchKey === expectedSearchKey) {
        setExpectedSearchKey(null);
      }
    } else if (activeTab !== resolvedUrlTab) {
      setActiveTab(resolvedUrlTab);
    }
  }

  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [visitors, setVisitors] = useState<any[]>([]);
  const [studentLogs, setStudentLogs] = useState<any[]>([]);
  const [securityStaff, setSecurityStaff] = useState<SecurityStaffMember[]>([]);
  const [checkpoints, setCheckpoints] = useState<GateCheckpoint[]>([]);
  const [reports, setReports] = useState<GateReportsPayload | null>(null);

  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingTab, setLoadingTab] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);

  // Filters
  const [visitorSearch, setVisitorSearch] = useState("");
  const [visitorStatusFilter, setVisitorStatusFilter] = useState("ALL");
  const [visitorGateFilter, setVisitorGateFilter] = useState("ALL");
  const [visitorDateScope, setVisitorDateScope] = useState<"ALL" | "TODAY_CHECKIN" | "TODAY_CHECKOUT">("ALL");

  const [studentSearch, setStudentSearch] = useState("");
  const [studentTypeFilter, setStudentTypeFilter] = useState("ALL");
  const [studentGateFilter, setStudentGateFilter] = useState("ALL");

  const [reportStartDate, setReportStartDate] = useState(getTodayIstKey);
  const [reportEndDate, setReportEndDate] = useState(getTodayIstKey);
  const [reportGateFilter, setReportGateFilter] = useState("ALL");
  const [reportMovementFilter, setReportMovementFilter] = useState<"ALL" | "CHECKINS" | "CHECKOUTS">("ALL");

  // Visitor Modal
  const [isVisitorModalOpen, setIsVisitorModalOpen] = useState(false);
  const [visitorName, setVisitorName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [idProofType, setIdProofType] = useState("Aadhaar Card");
  const [idProofNumber, setIdProofNumber] = useState("");
  const [organization, setOrganization] = useState("");
  const [purpose, setPurpose] = useState("");
  const [hostName, setHostName] = useState("");
  const [hostDepartment, setHostDepartment] = useState("");
  const [gateName, setGateName] = useState("Main Security Gate");
  const [vehicleNumber, setVehicleNumber] = useState("");

  // Pass Detail / Badge Modal
  const [selectedPass, setSelectedPass] = useState<any | null>(null);

  // Student Transit Modal
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [logType, setLogType] = useState<"ENTRY" | "EXIT">("ENTRY");
  const [studentGateName, setStudentGateName] = useState("Main Gate");

  // Security Staff Modal
  const [isSecurityStaffModalOpen, setIsSecurityStaffModalOpen] = useState(false);
  const [securityStaffForm, setSecurityStaffForm] = useState({
    fullName: "",
    email: "",
    role: "SECURITY_SUPERVISOR" as SecurityRole,
    phone: "",
  });
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);

  // Checkpoint Modal
  const [isCheckpointModalOpen, setIsCheckpointModalOpen] = useState(false);
  const [editingCheckpointId, setEditingCheckpointId] = useState<string | null>(null);
  const [checkpointForm, setCheckpointForm] = useState({
    name: "",
    code: "",
    location: "",
    gateType: "MAIN" as GateCheckpoint["gateType"],
    status: "ACTIVE" as GateCheckpoint["status"],
  });

  const bringWorkspaceIntoView = useCallback(() => {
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

  const navigateToTab = useCallback(
    (tab: GateTab, cardKey: GateCardKey | null = null) => {
      setActiveTab(tab);
      setSelectedCard(cardKey);
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        if (tab === "overview") params.delete("tab");
        else params.set("tab", tab);
        const query = params.toString();
        setExpectedSearchKey(query);
        const nextUrl = query ? `/admin/gate-management?${query}` : "/admin/gate-management";
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (nextUrl !== currentUrl) {
          window.history.pushState(window.history.state, "", nextUrl);
        }
      }
      bringWorkspaceIntoView();
    },
    [bringWorkspaceIntoView],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const nextRaw = params.get("tab");
      const nextTab = isGateTab(nextRaw) ? nextRaw : "overview";
      setExpectedSearchKey(null);
      setPrevSearchKey(params.toString());
      setActiveTab(nextTab);
      bringWorkspaceIntoView();
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [bringWorkspaceIntoView]);

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await fetch("/api/admin/gate-management?tab=overview", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || "Unable to load Gate Management summary.");
      }
      setOverview(json.data);
      if (Array.isArray(json.data.checkpoints)) {
        setCheckpoints(json.data.checkpoints);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load Gate Management summary.");
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const fetchTabPayload = useCallback(async (tab: GateTab) => {
    if (tab === "overview") {
      await fetchOverview();
      return;
    }
    setLoadingTab(true);
    try {
      if (tab === "visitors") {
        const res = await fetch("/api/admin/gate-management?tab=visitors&take=100", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error || "Unable to load visitor passes.");
        setVisitors(Array.isArray(json.data) ? json.data : []);
      } else if (tab === "student_logs") {
        const res = await fetch("/api/admin/gate-management?tab=campus_logs&take=100", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error || "Unable to load student transit logs.");
        setStudentLogs(Array.isArray(json.data) ? json.data : []);
      } else if (tab === "security_staff") {
        const res = await fetch("/api/admin/gate-management?tab=security_staff", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error || "Unable to load security staff.");
        setSecurityStaff(Array.isArray(json.data) ? json.data : []);
      } else if (tab === "checkpoints") {
        const res = await fetch("/api/admin/gate-management?tab=checkpoints", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error || "Unable to load gate checkpoints.");
        setCheckpoints(Array.isArray(json.data) ? json.data : []);
      } else if (tab === "reports") {
        const params = new URLSearchParams({
          tab: "reports",
          startDate: reportStartDate,
          endDate: reportEndDate,
          gateName: reportGateFilter,
          take: "100",
        });
        const res = await fetch(`/api/admin/gate-management?${params.toString()}`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error || "Unable to load gate reports.");
        setReports(json.data || null);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load Gate Management data.");
    } finally {
      setLoadingTab(false);
    }
  }, [fetchOverview, reportEndDate, reportGateFilter, reportStartDate]);

  useEffect(() => {
    void fetchOverview();
    fetch("/api/admin/students/directory?take=200")
      .then((r) => r.json())
      .then((j) => {
        if (j?.success && Array.isArray(j.data)) setDirectoryStudents(j.data);
      })
      .catch(() => {});
  }, [fetchOverview]);

  useEffect(() => {
    if (activeTab !== "overview") {
      void fetchTabPayload(activeTab);
    }
  }, [activeTab, fetchTabPayload]);

  const handleCardClick = (cardKey: GateCardKey) => {
    const togglingOff = selectedCard === cardKey;
    const todayIst = getTodayIstKey();
    if (cardKey === "on_campus") {
      setVisitorStatusFilter(togglingOff ? "ALL" : "CHECKED_IN");
      setVisitorDateScope("ALL");
      navigateToTab("visitors", togglingOff ? null : "on_campus");
      return;
    }
    if (cardKey === "checkins") {
      setReportStartDate(todayIst);
      setReportEndDate(todayIst);
      setReportMovementFilter(togglingOff ? "ALL" : "CHECKINS");
      navigateToTab("reports", togglingOff ? null : "checkins");
      return;
    }
    if (cardKey === "checkouts") {
      setReportStartDate(todayIst);
      setReportEndDate(todayIst);
      setReportMovementFilter(togglingOff ? "ALL" : "CHECKOUTS");
      navigateToTab("reports", togglingOff ? null : "checkouts");
      return;
    }
    if (cardKey === "checkpoints") {
      navigateToTab("checkpoints", togglingOff ? null : "checkpoints");
      return;
    }
    navigateToTab("security_staff", togglingOff ? null : "personnel");
  };

  const gateOptions = useMemo(() => {
    const names = new Set<string>();
    for (const cp of checkpoints) {
      if (cp.status === "ACTIVE" && cp.name.trim()) names.add(cp.name.trim());
    }
    for (const v of visitors) {
      if (v.gateName && String(v.gateName).trim()) names.add(String(v.gateName).trim());
    }
    for (const l of studentLogs) {
      if (l.gateName && String(l.gateName).trim()) names.add(String(l.gateName).trim());
    }
    if (names.size === 0) {
      names.add("Main Gate");
      names.add("Main Security Gate");
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [checkpoints, studentLogs, visitors]);

  const handleRegisterVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visitorName.trim() || !phoneNumber.trim() || !purpose.trim() || !hostName.trim()) return;
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorName: visitorName.trim(),
          phoneNumber: phoneNumber.trim(),
          idProofType,
          idProofNumber: idProofNumber.trim() || undefined,
          organization: organization.trim() || undefined,
          purpose: purpose.trim(),
          hostName: hostName.trim(),
          hostDepartment: hostDepartment.trim() || undefined,
          gateName,
          vehicleNumber: vehicleNumber.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Failed to register visitor." });
        return;
      }
      setIsVisitorModalOpen(false);
      setVisitorName("");
      setPhoneNumber("");
      setIdProofNumber("");
      setOrganization("");
      setPurpose("");
      setHostName("");
      setHostDepartment("");
      setVehicleNumber("");
      setSelectedPass(data.data);
      setActionFeedback({ type: "success", text: `Visitor pass ${data.data?.passNumber || ""} issued.` });
      await Promise.all([fetchOverview(), fetchTabPayload("visitors")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to register visitor." });
    }
  };

  const handleCheckout = async (passId: string) => {
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Failed to check out visitor." });
        return;
      }
      setActionFeedback({ type: "success", text: data.message || "Visitor checked out." });
      await Promise.all([fetchOverview(), fetchTabPayload("visitors")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to check out visitor." });
    }
  };

  const handleStudentLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "CAMPUS_STUDENT_LOG",
          studentId: selectedStudentId,
          logType,
          gateName: studentGateName,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Failed to record student movement." });
        return;
      }
      setIsStudentModalOpen(false);
      setSelectedStudentId("");
      setActionFeedback({ type: "success", text: `Student ${logType.toLowerCase()} recorded at ${studentGateName}.` });
      await Promise.all([fetchOverview(), fetchTabPayload("student_logs")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to record student movement." });
    }
  };

  const handleSaveSecurityStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingStaffId) {
      try {
        const res = await fetch("/api/admin/gate-management", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "SECURITY_STAFF_UPDATE_ROLE",
            userId: editingStaffId,
            role: securityStaffForm.role,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          setActionFeedback({ type: "error", text: data?.error || "Failed to update security role." });
          return;
        }
        setIsSecurityStaffModalOpen(false);
        setEditingStaffId(null);
        setActionFeedback({ type: "success", text: data.message || "Security staff role updated." });
        await Promise.all([fetchOverview(), fetchTabPayload("security_staff")]);
      } catch (err: any) {
        setActionFeedback({ type: "error", text: err?.message || "Failed to update security role." });
      }
      return;
    }

    if (!securityStaffForm.fullName.trim() || !securityStaffForm.email.trim()) return;
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SECURITY_STAFF_CREATE",
          ...securityStaffForm,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Failed to provision security staff." });
        return;
      }
      setIsSecurityStaffModalOpen(false);
      setSecurityStaffForm({ fullName: "", email: "", role: "SECURITY_SUPERVISOR", phone: "" });
      setActionFeedback({ type: "success", text: data.message || "Security staff account provisioned." });
      await Promise.all([fetchOverview(), fetchTabPayload("security_staff")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to provision security staff." });
    }
  };

  const handleRevokeSecurityStaff = async (targetUserId: string) => {
    if (
      !window.confirm(
        "Revoke this security staff assignment? The account will be deactivated and lose Security Portal access.",
      )
    ) {
      return;
    }
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SECURITY_STAFF_REVOKE",
          userId: targetUserId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Failed to revoke security access." });
        return;
      }
      setActionFeedback({ type: "success", text: data.message || "Security access revoked." });
      await Promise.all([fetchOverview(), fetchTabPayload("security_staff")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to revoke security access." });
    }
  };

  const openSecurityStaffModal = (staff?: SecurityStaffMember) => {
    if (staff) {
      setEditingStaffId(staff.id);
      setSecurityStaffForm({
        fullName: staff.fullName || "",
        email: staff.email,
        role: staff.role,
        phone: "",
      });
    } else {
      setEditingStaffId(null);
      setSecurityStaffForm({ fullName: "", email: "", role: "SECURITY_SUPERVISOR", phone: "" });
    }
    setIsSecurityStaffModalOpen(true);
  };

  const openCheckpointModal = (cp?: GateCheckpoint) => {
    if (cp) {
      setEditingCheckpointId(cp.id);
      setCheckpointForm({
        name: cp.name,
        code: cp.code,
        location: cp.location,
        gateType: cp.gateType,
        status: cp.status,
      });
    } else {
      setEditingCheckpointId(null);
      setCheckpointForm({
        name: "",
        code: "",
        location: "",
        gateType: "MAIN",
        status: "ACTIVE",
      });
    }
    setIsCheckpointModalOpen(true);
  };

  const handleSaveCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkpointForm.name.trim()) return;
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: editingCheckpointId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SAVE_CHECKPOINT",
          id: editingCheckpointId || undefined,
          ...checkpointForm,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Unable to save checkpoint." });
        return;
      }
      setIsCheckpointModalOpen(false);
      setEditingCheckpointId(null);
      setActionFeedback({ type: "success", text: data.message || "Gate checkpoint saved." });
      await Promise.all([fetchOverview(), fetchTabPayload("checkpoints")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Unable to save checkpoint." });
    }
  };

  const handleToggleCheckpointStatus = async (cp: GateCheckpoint) => {
    const nextStatus = cp.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SAVE_CHECKPOINT",
          ...cp,
          status: nextStatus,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Failed to update checkpoint status." });
        return;
      }
      setActionFeedback({ type: "success", text: `${cp.name} marked ${nextStatus}.` });
      await Promise.all([fetchOverview(), fetchTabPayload("checkpoints")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to update checkpoint status." });
    }
  };

  const handleDeleteCheckpoint = async (cp: GateCheckpoint) => {
    if (!window.confirm(`Delete checkpoint "${cp.name}"? Existing logs referencing its name remain intact.`)) return;
    try {
      const res = await fetch("/api/admin/gate-management", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "DELETE_CHECKPOINT", id: cp.id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionFeedback({ type: "error", text: data?.error || "Failed to delete checkpoint." });
        return;
      }
      setActionFeedback({ type: "success", text: data.message || "Checkpoint deleted." });
      await Promise.all([fetchOverview(), fetchTabPayload("checkpoints")]);
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to delete checkpoint." });
    }
  };

  const filteredReportVisitors = useMemo(() => {
    if (!reports) return [];
    const rangeStart = reports.startDate || reportStartDate;
    const rangeEnd = reports.endDate || reportEndDate;
    return reports.visitors.filter((v) => {
      if (reportMovementFilter === "CHECKINS") {
        const key = toIstDateKey(v.checkInTime);
        return Boolean(key && key >= rangeStart && key <= rangeEnd);
      }
      if (reportMovementFilter === "CHECKOUTS") {
        const key = toIstDateKey(v.checkOutTime);
        return v.status === "CHECKED_OUT" && Boolean(key && key >= rangeStart && key <= rangeEnd);
      }
      return true;
    });
  }, [reportEndDate, reportMovementFilter, reportStartDate, reports]);

  const filteredReportStudentLogs = useMemo(() => {
    if (!reports) return [];
    return reports.studentLogs.filter((l) => {
      if (reportMovementFilter === "CHECKINS") return l.logType === "ENTRY";
      if (reportMovementFilter === "CHECKOUTS") return l.logType === "EXIT";
      return true;
    });
  }, [reportMovementFilter, reports]);

  const exportGateCsv = () => {
    if (!reports) return;
    const rows = [
      ["Category", "Timestamp (IST)", "Subject", "Identifier", "Gate", "Movement / Status", "Details"],
      ...filteredReportVisitors.map((v) => [
        "Visitor",
        new Date(
          reportMovementFilter === "CHECKOUTS" && v.checkOutTime ? v.checkOutTime : v.checkInTime,
        ).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
        v.visitorName,
        v.passNumber,
        v.gateName || "Main Gate",
        v.status,
        `${v.purpose} (Host: ${v.hostName})`,
      ]),
      ...filteredReportStudentLogs.map((l) => [
        "Student Transit",
        new Date(l.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
        l.student?.fullName || "Student",
        l.student?.rollNumber || l.studentId,
        l.gateName || "Main Gate",
        l.logType,
        `Recorded by: ${l.verifiedBy || "Security Desk"}`,
      ]),
    ];
    const csv = rows.map((cols) => cols.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `gate-activity-${reports.startDate}-to-${reports.endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const filteredVisitors = useMemo(() => {
    const q = visitorSearch.trim().toLowerCase();
    const todayIst = getTodayIstKey();
    return visitors.filter((v) => {
      const matchSearch =
        !q ||
        `${v.visitorName || ""} ${v.passNumber || ""} ${v.hostName || ""} ${v.vehicleNumber || ""} ${v.phoneNumber || ""}`
          .toLowerCase()
          .includes(q);
      const matchStatus = visitorStatusFilter === "ALL" || v.status === visitorStatusFilter;
      const matchGate = visitorGateFilter === "ALL" || (v.gateName || "Main Gate") === visitorGateFilter;
      const matchDateScope =
        visitorDateScope === "ALL"
          ? true
          : visitorDateScope === "TODAY_CHECKIN"
            ? toIstDateKey(v.checkInTime) === todayIst
            : v.status === "CHECKED_OUT" && toIstDateKey(v.checkOutTime) === todayIst;
      return matchSearch && matchStatus && matchGate && matchDateScope;
    });
  }, [visitorDateScope, visitorGateFilter, visitorSearch, visitorStatusFilter, visitors]);

  const filteredStudentLogs = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return studentLogs.filter((l) => {
      const matchSearch =
        !q ||
        `${l.student?.fullName || ""} ${l.student?.rollNumber || ""} ${l.gateName || ""} ${l.verifiedBy || ""}`
          .toLowerCase()
          .includes(q);
      const matchType = studentTypeFilter === "ALL" || l.logType === studentTypeFilter;
      const matchGate = studentGateFilter === "ALL" || (l.gateName || "Main Gate") === studentGateFilter;
      return matchSearch && matchType && matchGate;
    });
  }, [studentGateFilter, studentLogs, studentSearch, studentTypeFilter]);

  const summary = overview?.summary;
  const unavailable = Boolean(loadError && !overview);

  return (
    <div ref={workspaceTopRef} className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Gate Management
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Manage campus entry and exit, visitor passes, student movement, security personnel and gate operations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchTabPayload(activeTab)}
            disabled={loadingOverview || loadingTab}
            className="h-9 px-3 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview || loadingTab ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Button
            type="button"
            onClick={() => setIsStudentModalOpen(true)}
            variant="outline"
            size="sm"
            disabled={Boolean(loadError)}
            className="h-9 px-3 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <Users className="w-3.5 h-3.5 text-[#F5A000]" />
            <span>Log Student Transit</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              setGateName(gateOptions[0] || "Main Security Gate");
              setIsVisitorModalOpen(true);
            }}
            size="sm"
            disabled={Boolean(loadError)}
            className="h-9 px-3 rounded-lg bg-[#F5A000] hover:bg-[#D98E00] text-white text-xs font-semibold gap-1.5 shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Register Visitor</span>
          </Button>
          <Button
            type="button"
            onClick={() => openSecurityStaffModal()}
            size="sm"
            disabled={Boolean(loadError)}
            className="h-9 px-3 rounded-lg bg-[#123B5A] hover:bg-[#0F2E4A] text-white text-xs font-semibold gap-1.5 shadow-xs"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Security Staff</span>
          </Button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button
            type="button"
            onClick={() => void fetchTabPayload(activeTab)}
            disabled={loadingOverview || loadingTab}
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {actionFeedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-lg border p-3 text-sm ${
            actionFeedback.type === "error"
              ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 5 Clickable Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:gap-4">
        <InteractiveSummaryCard
          label="Currently on Campus"
          value={unavailable ? "—" : loadingOverview && !summary ? "—" : summary?.currentlyOnCampus ?? 0}
          description={unavailable ? "Data unavailable" : "Active visitor badges"}
          icon={<UserCheck className="w-5 h-5" />}
          accent="amber"
          selected={selectedCard === "on_campus"}
          ariaLabel="Currently on Campus. Open active visitor badges"
          onClick={() => handleCardClick("on_campus")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Total Check-ins Today"
          value={unavailable ? "—" : loadingOverview && !summary ? "—" : summary?.totalCheckInsToday ?? 0}
          description={
            unavailable
              ? "Data unavailable"
              : `${summary?.visitorCheckInsToday ?? 0} visitors · ${summary?.studentEntriesToday ?? 0} students (IST)`
          }
          icon={<Clock className="w-5 h-5" />}
          accent="green"
          selected={selectedCard === "checkins"}
          ariaLabel="Total Check-ins Today. Filter activity records to today's check-ins"
          onClick={() => handleCardClick("checkins")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Total Check-outs Today"
          value={unavailable ? "—" : loadingOverview && !summary ? "—" : summary?.totalCheckOutsToday ?? 0}
          description={
            unavailable
              ? "Data unavailable"
              : `${summary?.visitorCheckOutsToday ?? 0} visitors · ${summary?.studentExitsToday ?? 0} students (IST)`
          }
          icon={<UserX className="w-5 h-5" />}
          accent="slate"
          selected={selectedCard === "checkouts"}
          ariaLabel="Total Check-outs Today. Filter activity records to today's check-outs"
          onClick={() => handleCardClick("checkouts")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Gate Checkpoints"
          value={
            unavailable
              ? "—"
              : loadingOverview && !summary
                ? "—"
                : summary?.totalCheckpoints === 0
                  ? 0
                  : `${summary?.activeCheckpoints ?? 0} Active`
          }
          description={
            unavailable
              ? "Data unavailable"
              : summary?.totalCheckpoints === 0
                ? "No checkpoints configured"
                : `${summary?.totalCheckpoints ?? 0} configured gates`
          }
          icon={<Building className="w-5 h-5" />}
          accent="navy"
          selected={selectedCard === "checkpoints"}
          ariaLabel="Gate Checkpoints. Open checkpoint configuration"
          onClick={() => handleCardClick("checkpoints")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Security Personnel"
          value={unavailable ? "—" : loadingOverview && !summary ? "—" : summary?.activeSecurityPersonnel ?? 0}
          description={
            unavailable
              ? "Data unavailable"
              : `${summary?.supervisors ?? 0} Supervisors · ${summary?.guards ?? 0} Guards`
          }
          icon={<Shield className="w-5 h-5" />}
          accent="purple"
          selected={selectedCard === "personnel"}
          ariaLabel="Security Personnel. Open Security Staff management"
          onClick={() => handleCardClick("personnel")}
          preventTextSelection
        />
      </div>

      {/* Rounded Pill Tab Strip */}
      <nav
        aria-label="Gate management sections"
        className="flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]"
      >
        {[
          { id: "overview" as const, label: "Overview", icon: LayoutDashboard },
          { id: "visitors" as const, label: "Visitor Passes & Badges", icon: UserCheck },
          { id: "student_logs" as const, label: "Student In / Out Transit Logs", icon: Users },
          { id: "security_staff" as const, label: "Security Staff", icon: Shield },
          { id: "checkpoints" as const, label: "Gate Checkpoints", icon: MapPin },
          { id: "reports" as const, label: "Reports & Activity Logs", icon: ClipboardList },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => navigateToTab(id)}
            aria-current={activeTab === id ? "page" : undefined}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
              activeTab === id
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* TAB 1: Overview */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white flex flex-col h-full">
              <CardHeader className="p-4 border-b border-[#E2E8F0]">
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  Today&apos;s Visitor Activity (IST {overview?.istDate || getTodayIstKey()})
                </CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Recent visitor passes issued or active at campus gates
                </p>
              </CardHeader>
              <CardContent className="p-4 flex-1 flex flex-col">
                {loadingOverview && !overview ? (
                  <div className="flex-1 flex items-center justify-center min-h-[200px] text-xs text-[#64748B]">
                    Loading recent visitor passes...
                  </div>
                ) : !overview?.recentVisitors?.length ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-10 text-center min-h-[200px]">
                    <UserCheck className="w-6 h-6 text-[#94A3B8] mb-2" />
                    <p className="text-xs font-semibold text-[#475569]">No visitor activity recorded</p>
                    <p className="text-[11px] text-[#64748B] mt-1">
                      Issued visitor gate passes will appear here once guests check in.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F1F5F9]">
                    {overview.recentVisitors.map((v: any) => (
                      <div key={v.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1E293B] truncate">
                            {v.visitorName} <span className="font-mono text-[#64748B]">· {v.passNumber}</span>
                          </p>
                          <p className="text-[#64748B] truncate">
                            {v.purpose} · Host: {v.hostName} · {v.gateName || "Main Gate"}
                          </p>
                        </div>
                        <Badge variant={v.status === "CHECKED_IN" ? "success" : "neutral"} className="text-[10px] shrink-0">
                          {v.status === "CHECKED_IN" ? "On Campus" : "Checked Out"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white flex flex-col h-full">
              <CardHeader className="p-4 border-b border-[#E2E8F0]">
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  Recent Student Transit Movements
                </CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Tracked separately from visitor registrations
                </p>
              </CardHeader>
              <CardContent className="p-4 flex-1 flex flex-col">
                {loadingOverview && !overview ? (
                  <div className="flex-1 flex items-center justify-center min-h-[200px] text-xs text-[#64748B]">
                    Loading student movements...
                  </div>
                ) : !overview?.recentStudentLogs?.length ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-10 text-center min-h-[200px]">
                    <Users className="w-6 h-6 text-[#94A3B8] mb-2" />
                    <p className="text-xs font-semibold text-[#475569]">No student transit logs recorded</p>
                    <p className="text-[11px] text-[#64748B] mt-1">
                      Student entry and exit scans recorded at checkpoints will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F1F5F9]">
                    {overview.recentStudentLogs.map((log: any) => (
                      <div key={log.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1E293B] truncate">
                            {log.student?.fullName || "Student"}{" "}
                            <span className="font-mono text-[#64748B]">
                              {log.student?.rollNumber ? `(${log.student.rollNumber})` : ""}
                            </span>
                          </p>
                          <p className="text-[#64748B] truncate">
                            {log.gateName} · {new Date(log.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                          </p>
                        </div>
                        <Badge variant={log.logType === "ENTRY" ? "success" : "neutral"} className="text-[10px] shrink-0">
                          {log.logType}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: Visitor Passes & Badges */}
      {activeTab === "visitors" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">Visitor Ledger &amp; Badge Passes</CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Showing {filteredVisitors.length} of {visitors.length} visitor pass records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#94A3B8]" />
                  <Input
                    placeholder="Search name, pass no, host, vehicle..."
                    value={visitorSearch}
                    onChange={(e) => setVisitorSearch(e.target.value)}
                    className="pl-8 text-xs h-8 bg-[#F8FAFC]"
                  />
                </div>
                <select
                  aria-label="Filter visitor status"
                  value={visitorStatusFilter}
                  onChange={(e) => {
                    setVisitorStatusFilter(e.target.value);
                    setVisitorDateScope("ALL");
                  }}
                  className="text-xs h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
                >
                  <option value="ALL">All Status</option>
                  <option value="CHECKED_IN">On Campus (Active)</option>
                  <option value="CHECKED_OUT">Checked Out</option>
                </select>
                <select
                  aria-label="Filter visitor IST date"
                  value={visitorDateScope}
                  onChange={(e) => setVisitorDateScope(e.target.value as "ALL" | "TODAY_CHECKIN" | "TODAY_CHECKOUT")}
                  className="text-xs h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
                >
                  <option value="ALL">All Dates</option>
                  <option value="TODAY_CHECKIN">Checked in Today (IST)</option>
                  <option value="TODAY_CHECKOUT">Checked out Today (IST)</option>
                </select>
                <select
                  aria-label="Filter visitor gate"
                  value={visitorGateFilter}
                  onChange={(e) => setVisitorGateFilter(e.target.value)}
                  className="text-xs h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
                >
                  <option value="ALL">All Gates</option>
                  {gateOptions.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#475569]">Pass No</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Visitor</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Purpose &amp; Org</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Host Person &amp; Dept</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Gate / Vehicle</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Timestamps (IST)</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Status</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingTab ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-8 text-xs text-[#64748B]">
                      Loading visitor passes...
                    </TableCell>
                  </TableRow>
                ) : filteredVisitors.length === 0 ? (
                  <TableEmpty colSpan={8} message="No visitor passes recorded for the selected filters." />
                ) : (
                  filteredVisitors.map((v) => (
                    <TableRow key={v.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <TableCell className="font-mono text-xs font-bold text-[#123B5A]">{v.passNumber}</TableCell>
                      <TableCell>
                        <div className="font-semibold text-xs text-[#1E293B]">{v.visitorName}</div>
                        <div className="text-[11px] text-[#64748B] flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3 text-[#94A3B8]" />
                          {v.phoneNumber}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-medium text-[#1E293B]">{v.purpose}</div>
                        <div className="text-[10px] text-[#64748B]">{v.organization}</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-semibold text-[#1E293B]">{v.hostName}</div>
                        <div className="text-[10px] text-[#64748B]">{v.hostDepartment}</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-xs text-[#1E293B] flex items-center gap-1">
                          <Building className="w-3 h-3 text-[#64748B]" />
                          <span>{v.gateName || "Main Gate"}</span>
                        </div>
                        {v.vehicleNumber && v.vehicleNumber !== "None" && (
                          <div className="text-[10px] text-[#64748B] flex items-center gap-1 mt-0.5 font-mono">
                            <Car className="w-3 h-3 text-[#94A3B8]" />
                            {v.vehicleNumber}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="text-[11px] text-[#1E293B] font-medium">
                          In: {new Date(v.checkInTime).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}
                        </div>
                        {v.checkOutTime && (
                          <div className="text-[10px] text-[#64748B]">
                            Out: {new Date(v.checkOutTime).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={v.status === "CHECKED_IN" ? "success" : "neutral"} className="text-[10px]">
                          {v.status === "CHECKED_IN" ? "On Campus" : "Checked Out"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedPass(v)}
                            className="h-7 px-2 text-[11px] border-[#CBD5E1]"
                          >
                            <QrCode className="w-3 h-3 mr-1 text-[#F5A000]" />
                            Badge
                          </Button>
                          {v.status === "CHECKED_IN" && (
                            <Button
                              size="sm"
                              onClick={() => void handleCheckout(v.id)}
                              className="h-7 px-2 text-[11px] bg-[#EF4444] hover:bg-[#DC2626] text-white"
                            >
                              <LogOut className="w-3 h-3 mr-1" />
                              Check Out
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: Student In / Out Transit Logs */}
      {activeTab === "student_logs" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  Student In / Out Transit Movement Ledger
                </CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Authorized student campus gate entries and exits ({filteredStudentLogs.length} matching records).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#94A3B8]" />
                  <Input
                    placeholder="Search student, roll no, guard..."
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    className="pl-8 text-xs h-8 bg-[#F8FAFC]"
                  />
                </div>
                <select
                  aria-label="Filter transit type"
                  value={studentTypeFilter}
                  onChange={(e) => setStudentTypeFilter(e.target.value)}
                  className="text-xs h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
                >
                  <option value="ALL">All Types</option>
                  <option value="ENTRY">ENTRY</option>
                  <option value="EXIT">EXIT</option>
                </select>
                <select
                  aria-label="Filter student transit gate"
                  value={studentGateFilter}
                  onChange={(e) => setStudentGateFilter(e.target.value)}
                  className="text-xs h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
                >
                  <option value="ALL">All Gates</option>
                  {gateOptions.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#475569]">Date &amp; Time (IST)</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Student</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Roll No</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Transit Type</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Gate Checkpoint</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Recorded By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingTab ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-xs text-[#64748B]">
                      Loading student transit logs...
                    </TableCell>
                  </TableRow>
                ) : filteredStudentLogs.length === 0 ? (
                  <TableEmpty colSpan={6} message="No student gate logs match the current filters." />
                ) : (
                  filteredStudentLogs.map((log) => (
                    <TableRow key={log.id} className="hover:bg-[#F8FAFC]">
                      <TableCell className="text-xs text-[#1E293B]">
                        {new Date(log.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-[#1E293B]">
                        {log.student?.fullName || "Student"}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-[#64748B]">
                        {log.student?.rollNumber || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={log.logType === "ENTRY" ? "success" : "neutral"} className="text-[10px]">
                          {log.logType}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-[#1E293B]">{log.gateName}</TableCell>
                      <TableCell className="text-xs text-[#64748B]">{log.verifiedBy || "Security Desk"}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* TAB 4: Security Staff */}
      {activeTab === "security_staff" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#7C3AED]" />
                <span>Security Personnel Roster</span>
              </CardTitle>
              <p className="text-xs text-[#64748B] mt-0.5">
                {securityStaff.filter((s) => s.isActive && s.status === "ACTIVE").length} Active ·{" "}
                {securityStaff.filter((s) => s.role === "SECURITY_SUPERVISOR").length} Supervisors ·{" "}
                {securityStaff.filter((s) => s.role === "SECURITY_GUARD").length} Guards
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => openSecurityStaffModal()}
              className="h-8 px-3 text-xs bg-[#123B5A] text-white hover:bg-[#0F2E4A]"
            >
              <UserPlus className="w-3.5 h-3.5 mr-1.5" />
              Add Security Staff
            </Button>
          </CardHeader>

          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#475569]">Name</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Email</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Role</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Account Status</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Last Login</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Created</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingTab ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8 text-xs text-[#64748B]">
                      <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1 text-[#7C3AED]" />
                      Loading security personnel...
                    </TableCell>
                  </TableRow>
                ) : securityStaff.length === 0 ? (
                  <TableEmpty colSpan={7} message="No security personnel assigned. Use 'Add Security Staff' to provision accounts." />
                ) : (
                  securityStaff.map((s) => (
                    <TableRow key={s.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <TableCell className="font-semibold text-xs text-[#1E293B]">{s.fullName || "—"}</TableCell>
                      <TableCell className="text-xs font-mono text-[#64748B]">{s.email}</TableCell>
                      <TableCell>
                        <Badge variant={s.role === "SECURITY_SUPERVISOR" ? "brand" : "secondary"} className="text-[10px]">
                          {s.role === "SECURITY_SUPERVISOR" ? "Supervisor" : "Guard"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={s.isActive && s.status === "ACTIVE" ? "success" : "neutral"} className="text-[10px]">
                          {s.isActive && s.status === "ACTIVE" ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-[11px] text-[#64748B]">
                        {s.lastLoginAt ? new Date(s.lastLoginAt).toLocaleDateString("en-IN") : "Never"}
                      </TableCell>
                      <TableCell className="text-[11px] text-[#64748B]">
                        {new Date(s.createdAt).toLocaleDateString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openSecurityStaffModal(s)}
                            className="h-7 px-2 text-[11px] border-[#CBD5E1]"
                          >
                            <UserCog className="w-3 h-3 mr-1 text-[#7C3AED]" />
                            Role
                          </Button>
                          {s.isActive && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleRevokeSecurityStaff(s.id)}
                              className="h-7 px-2 text-[11px] border-[#EF4444] text-[#EF4444] hover:bg-[#FEF2F2]"
                            >
                              <UserMinus className="w-3 h-3 mr-1" />
                              Revoke
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* TAB 5: Gate Checkpoints */}
      {activeTab === "checkpoints" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Configured Gate Checkpoints ({checkpoints.length})
              </CardTitle>
              <p className="text-xs text-[#64748B] mt-0.5">
                Configure active campus gates used in visitor badge issuance and student transit logs.
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => openCheckpointModal()}
              className="h-8 px-3 text-xs bg-[#123B5A] text-white hover:bg-[#0F2E4A]"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              Add Checkpoint
            </Button>
          </CardHeader>

          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#475569]">Gate Name</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Code</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Type</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Location / Wing</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Status</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingTab ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-xs text-[#64748B]">
                      Loading checkpoints...
                    </TableCell>
                  </TableRow>
                ) : checkpoints.length === 0 ? (
                  <TableEmpty colSpan={6} message="No gate checkpoints configured yet. Click 'Add Checkpoint' to define campus gates." />
                ) : (
                  checkpoints.map((cp) => (
                    <TableRow key={cp.id} className="hover:bg-[#F8FAFC]">
                      <TableCell className="text-xs font-semibold text-[#1E293B]">{cp.name}</TableCell>
                      <TableCell className="text-xs font-mono text-[#64748B]">{cp.code}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px]">{cp.gateType}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-[#475569]">{cp.location || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={cp.status === "ACTIVE" ? "success" : "neutral"} className="text-[10px]">
                          {cp.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openCheckpointModal(cp)}
                            className="h-7 px-2 text-[11px]"
                          >
                            <Edit2 className="w-3 h-3 mr-1" />
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleToggleCheckpointStatus(cp)}
                            className="h-7 px-2 text-[11px]"
                          >
                            {cp.status === "ACTIVE" ? "Deactivate" : "Activate"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleDeleteCheckpoint(cp)}
                            className="h-7 px-2 text-[11px] border-[#EF4444] text-[#EF4444] hover:bg-[#FEF2F2]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* TAB 6: Reports & Activity Logs */}
      {activeTab === "reports" && (
        <div className="space-y-5">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#64748B]">From (IST):</span>
                  <Input
                    type="date"
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                    className="h-8 w-36 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#64748B]">To (IST):</span>
                  <Input
                    type="date"
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                    className="h-8 w-36 text-xs"
                  />
                </div>
                <select
                  aria-label="Filter report gate"
                  value={reportGateFilter}
                  onChange={(e) => setReportGateFilter(e.target.value)}
                  className="text-xs h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
                >
                  <option value="ALL">All Gates</option>
                  {gateOptions.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter report movement type"
                  value={reportMovementFilter}
                  onChange={(e) => setReportMovementFilter(e.target.value as "ALL" | "CHECKINS" | "CHECKOUTS")}
                  className="text-xs h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
                >
                  <option value="ALL">All Movements</option>
                  <option value="CHECKINS">Check-ins Only (IST)</option>
                  <option value="CHECKOUTS">Check-outs Only (IST)</option>
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void fetchTabPayload("reports")}
                  disabled={loadingTab}
                  className="h-8 text-xs"
                >
                  Apply Filter
                </Button>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={exportGateCsv}
                disabled={!reports || (filteredReportVisitors.length === 0 && filteredReportStudentLogs.length === 0)}
                className="h-8 text-xs font-semibold gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </Button>
            </CardContent>
          </Card>

          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  {reportMovementFilter === "CHECKINS"
                    ? `Authorized Check-ins (${reports?.startDate || reportStartDate} to ${reports?.endDate || reportEndDate} IST)`
                    : reportMovementFilter === "CHECKOUTS"
                      ? `Completed Check-outs (${reports?.startDate || reportStartDate} to ${reports?.endDate || reportEndDate} IST)`
                      : `Filtered Activity Records (${reports?.startDate || reportStartDate} to ${reports?.endDate || reportEndDate} IST)`}
                </CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  {filteredReportVisitors.length} visitor record(s) and {filteredReportStudentLogs.length} student transit movement(s)
                </p>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#475569]">Category</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Subject</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Gate</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Movement</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Timestamp (IST)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingTab ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-xs text-[#64748B]">
                        Loading IST activity records...
                      </TableCell>
                    </TableRow>
                  ) : filteredReportVisitors.length === 0 && filteredReportStudentLogs.length === 0 ? (
                    <TableEmpty
                      colSpan={5}
                      message={
                        reportMovementFilter === "CHECKINS"
                          ? "No authorized visitor or student check-ins recorded in this IST date range."
                          : reportMovementFilter === "CHECKOUTS"
                            ? "No completed visitor or student check-outs recorded in this IST date range."
                            : "No gate activity recorded in this IST date range."
                      }
                    />
                  ) : (
                    <>
                      {filteredReportVisitors.map((v) => {
                        const displayTime =
                          reportMovementFilter === "CHECKOUTS" && v.checkOutTime
                            ? v.checkOutTime
                            : v.checkInTime;
                        const label =
                          reportMovementFilter === "CHECKOUTS"
                            ? "CHECKED_OUT"
                            : v.status === "CHECKED_IN"
                              ? "CHECKED_IN"
                              : v.status;
                        return (
                          <TableRow key={`rep-v-${v.id}`}>
                            <TableCell className="text-xs font-medium text-[#475569]">Visitor</TableCell>
                            <TableCell className="text-xs font-semibold text-[#1E293B]">
                              {v.visitorName}{" "}
                              <span className="font-mono text-[#64748B] font-normal">· {v.passNumber}</span>
                            </TableCell>
                            <TableCell className="text-xs text-[#475569]">{v.gateName || "Main Gate"}</TableCell>
                            <TableCell>
                              <Badge variant={label === "CHECKED_IN" ? "success" : "neutral"} className="text-[10px]">
                                {label === "CHECKED_IN" ? "Checked In" : "Checked Out"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-[#64748B]">
                              {new Date(displayTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {filteredReportStudentLogs.map((l) => (
                        <TableRow key={`rep-s-${l.id}`}>
                          <TableCell className="text-xs font-medium text-[#475569]">Student Transit</TableCell>
                          <TableCell className="text-xs font-semibold text-[#1E293B]">
                            {l.student?.fullName || "Student"}{" "}
                            <span className="font-mono text-[#64748B] font-normal">
                              {l.student?.rollNumber ? `(${l.student.rollNumber})` : ""}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-[#475569]">{l.gateName || "Main Gate"}</TableCell>
                          <TableCell>
                            <Badge variant={l.logType === "ENTRY" ? "success" : "neutral"} className="text-[10px]">
                              {l.logType}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-[#64748B]">
                            {new Date(l.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                          </TableCell>
                        </TableRow>
                      ))}
                    </>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Checkpoint Activity Breakdown ({reports?.startDate || reportStartDate} to {reports?.endDate || reportEndDate})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#475569]">Gate Checkpoint</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Visitor Check-ins</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Visitor Check-outs</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Student Entries</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Student Exits</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingTab ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-xs text-[#64748B]">
                        Loading gate report data...
                      </TableCell>
                    </TableRow>
                  ) : !reports?.gateBreakdown?.length ? (
                    <TableEmpty colSpan={5} message="No visitor or student gate activity recorded in this IST date range." />
                  ) : (
                    reports.gateBreakdown.map((row) => (
                      <TableRow key={row.gateName}>
                        <TableCell className="text-xs font-semibold text-[#1E293B]">{row.gateName}</TableCell>
                        <TableCell className="text-xs">{row.visitorEntries}</TableCell>
                        <TableCell className="text-xs">{row.visitorExits}</TableCell>
                        <TableCell className="text-xs">{row.studentEntries}</TableCell>
                        <TableCell className="text-xs">{row.studentExits}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#123B5A]" />
                Security &amp; Gate Audit Activity Log
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#475569]">Timestamp (IST)</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Action</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Entity</TableHead>
                    <TableHead className="text-xs font-bold text-[#475569]">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!reports?.auditLogs?.length ? (
                    <TableEmpty colSpan={4} message="No gate or security staff audit events recorded for this date range." />
                  ) : (
                    reports.auditLogs.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="text-xs text-[#64748B]">
                          {new Date(entry.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#1E293B]">{entry.action}</TableCell>
                        <TableCell className="text-xs text-[#475569]">{entry.entityType}</TableCell>
                        <TableCell className="text-xs font-mono text-[#64748B] truncate max-w-xs">
                          {entry.newValuesJson || entry.entityId || "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Visitor Registration Modal */}
      <Modal
        isOpen={isVisitorModalOpen}
        onClose={() => setIsVisitorModalOpen(false)}
        title="Visitor Gate Pass Registration"
      >
        <form onSubmit={handleRegisterVisitor} className="space-y-4 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Visitor Full Name *</label>
              <Input
                required
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="e.g. Visitor full name"
                className="text-xs h-9"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Phone Number *</label>
              <Input
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+91 98765 43210"
                className="text-xs h-9"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">ID Proof Type</label>
              <select
                value={idProofType}
                onChange={(e) => setIdProofType(e.target.value)}
                className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
              >
                <option value="Aadhaar Card">Aadhaar Card</option>
                <option value="Driving License">Driving License</option>
                <option value="Voter ID">Voter ID</option>
                <option value="Passport">Passport</option>
                <option value="Company / Student ID">Company / Student ID</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">ID Proof / Document No</label>
              <Input
                value={idProofNumber}
                onChange={(e) => setIdProofNumber(e.target.value)}
                placeholder="Document number (optional)"
                className="text-xs h-9"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Organization / Company</label>
              <Input
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="Parent / Vendor / Guest"
                className="text-xs h-9"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Vehicle Number</label>
              <Input
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="Vehicle registration (optional)"
                className="text-xs h-9"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Purpose of Visit *</label>
            <Input
              required
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="e.g. Admission inquiry, Parent meeting"
              className="text-xs h-9"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Host Contact Person *</label>
              <Input
                required
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                placeholder="Host staff / faculty name"
                className="text-xs h-9"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Host Department</label>
              <Input
                value={hostDepartment}
                onChange={(e) => setHostDepartment(e.target.value)}
                placeholder="Department or office"
                className="text-xs h-9"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Entry Gate</label>
            <select
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
            >
              {gateOptions.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <Button type="button" variant="outline" onClick={() => setIsVisitorModalOpen(false)} className="text-xs h-9">
              Cancel
            </Button>
            <Button type="submit" className="bg-[#F5A000] hover:bg-[#D98E00] text-white text-xs h-9">
              Issue Visitor Pass
            </Button>
          </div>
        </form>
      </Modal>

      {/* Pass Detail / Badge Modal */}
      {selectedPass && (
        <Modal
          isOpen={!!selectedPass}
          onClose={() => setSelectedPass(null)}
          title="Campus Visitor Pass Badge"
        >
          <div className="space-y-4 pt-2">
            <div className="p-4 rounded-xl border border-[#123B5A]/20 bg-[#F8FAFC] text-center space-y-2">
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-[#123B5A] uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4 text-[#F5A000]" /> Official Campus Visitor Pass
              </div>
              <h2 className="text-2xl font-black font-mono text-[#1E293B]">{selectedPass.passNumber}</h2>
              <p className="text-sm font-bold text-[#1E293B]">{selectedPass.visitorName}</p>
              <p className="text-xs text-[#64748B]">
                {selectedPass.organization || "Visitor"} • {selectedPass.phoneNumber}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-[#F8FAFC] p-3 rounded-lg border border-[#E2E8F0]">
              <div>
                <span className="text-[#64748B] block text-[11px]">Purpose</span>
                <span className="font-semibold text-[#1E293B]">{selectedPass.purpose}</span>
              </div>
              <div>
                <span className="text-[#64748B] block text-[11px]">Visiting Host</span>
                <span className="font-semibold text-[#1E293B]">{selectedPass.hostName}</span>
              </div>
              <div>
                <span className="text-[#64748B] block text-[11px]">Gate</span>
                <span className="font-semibold text-[#1E293B]">{selectedPass.gateName || "Main Gate"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block text-[11px]">Check-In Time (IST)</span>
                <span className="font-semibold text-[#1E293B]">
                  {new Date(selectedPass.checkInTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] text-[#64748B]">Issued by: {selectedPass.issuedBy || "Security Desk"}</span>
              <Button
                onClick={() => window.print()}
                className="bg-[#123B5A] hover:bg-[#0F2E4A] text-white text-xs h-8 print:hidden"
              >
                Print Visitor Badge
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Student Transit Modal */}
      <Modal
        isOpen={isStudentModalOpen}
        onClose={() => setIsStudentModalOpen(false)}
        title="Record Student Campus Transit"
      >
        <form onSubmit={handleStudentLog} className="space-y-4 pt-2">
          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Select Student *</label>
            <select
              required
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
            >
              <option value="">-- Choose Student --</option>
              {availableStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.rollNumber || s.admissionNumber || s.id})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Transit Type *</label>
              <select
                value={logType}
                onChange={(e) => setLogType(e.target.value as "ENTRY" | "EXIT")}
                className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
              >
                <option value="ENTRY">ENTRY (Entering Campus)</option>
                <option value="EXIT">EXIT (Leaving Campus)</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Checkpoint Gate</label>
              <select
                value={studentGateName}
                onChange={(e) => setStudentGateName(e.target.value)}
                className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
              >
                {gateOptions.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <Button type="button" variant="outline" onClick={() => setIsStudentModalOpen(false)} className="text-xs h-9">
              Cancel
            </Button>
            <Button type="submit" className="bg-[#123B5A] hover:bg-[#0F2E4A] text-white text-xs h-9">
              Record Movement
            </Button>
          </div>
        </form>
      </Modal>

      {/* Security Staff Modal */}
      <Modal
        isOpen={isSecurityStaffModalOpen}
        onClose={() => {
          setIsSecurityStaffModalOpen(false);
          setEditingStaffId(null);
          setSecurityStaffForm({ fullName: "", email: "", role: "SECURITY_SUPERVISOR", phone: "" });
        }}
        title={editingStaffId ? "Change Security Role" : "Add Security Staff"}
      >
        <form onSubmit={handleSaveSecurityStaff} className="space-y-4 pt-2">
          {!editingStaffId ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#1E293B] block mb-1">Full Name *</label>
                  <Input
                    required
                    value={securityStaffForm.fullName}
                    onChange={(e) => setSecurityStaffForm({ ...securityStaffForm, fullName: e.target.value })}
                    placeholder="Staff full name"
                    className="text-xs h-9"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#1E293B] block mb-1">Email *</label>
                  <Input
                    required
                    type="email"
                    value={securityStaffForm.email}
                    onChange={(e) => setSecurityStaffForm({ ...securityStaffForm, email: e.target.value })}
                    placeholder="security@institution.edu"
                    className="text-xs h-9"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#1E293B] block mb-1">Role *</label>
                  <select
                    value={securityStaffForm.role}
                    onChange={(e) => setSecurityStaffForm({ ...securityStaffForm, role: e.target.value as SecurityRole })}
                    className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
                  >
                    <option value="SECURITY_SUPERVISOR">Security Supervisor</option>
                    <option value="SECURITY_GUARD">Security Guard</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#1E293B] block mb-1">Phone</label>
                  <Input
                    value={securityStaffForm.phone}
                    onChange={(e) => setSecurityStaffForm({ ...securityStaffForm, phone: e.target.value })}
                    placeholder="+91 98765 43210 (optional)"
                    className="text-xs h-9"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="p-3 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                <p className="text-xs font-semibold text-[#1E293B]">Changing role for:</p>
                <p className="text-xs text-[#64748B] font-mono mt-1">
                  {securityStaffForm.fullName} &lt;{securityStaffForm.email}&gt;
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#1E293B] block mb-1">New Role *</label>
                <select
                  value={securityStaffForm.role}
                  onChange={(e) => setSecurityStaffForm({ ...securityStaffForm, role: e.target.value as SecurityRole })}
                  className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
                >
                  <option value="SECURITY_SUPERVISOR">Security Supervisor</option>
                  <option value="SECURITY_GUARD">Security Guard</option>
                </select>
                <p className="text-[10px] text-[#64748B] mt-1">
                  {securityStaffForm.role === "SECURITY_SUPERVISOR"
                    ? "Supervisors can issue/check out visitor passes and view campus reports."
                    : "Guards have read-only Security Portal visibility for gates and visitor passes."}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsSecurityStaffModalOpen(false);
                setEditingStaffId(null);
                setSecurityStaffForm({ fullName: "", email: "", role: "SECURITY_SUPERVISOR", phone: "" });
              }}
              className="text-xs h-9"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className={
                editingStaffId
                  ? "bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs h-9"
                  : "bg-[#123B5A] hover:bg-[#0F2E4A] text-white text-xs h-9"
              }
            >
              {editingStaffId ? "Update Role" : "Provision Security Account"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Checkpoint Modal */}
      <Modal
        isOpen={isCheckpointModalOpen}
        onClose={() => {
          setIsCheckpointModalOpen(false);
          setEditingCheckpointId(null);
        }}
        title={editingCheckpointId ? "Edit Gate Checkpoint" : "Add Gate Checkpoint"}
      >
        <form onSubmit={handleSaveCheckpoint} className="space-y-4 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Checkpoint Name *</label>
              <Input
                required
                value={checkpointForm.name}
                onChange={(e) => setCheckpointForm({ ...checkpointForm, name: e.target.value })}
                placeholder="e.g. Main Security Gate"
                className="text-xs h-9"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Gate Code</label>
              <Input
                value={checkpointForm.code}
                onChange={(e) => setCheckpointForm({ ...checkpointForm, code: e.target.value })}
                placeholder="e.g. GATE-01"
                className="text-xs h-9"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Checkpoint Type</label>
              <select
                value={checkpointForm.gateType}
                onChange={(e) =>
                  setCheckpointForm({ ...checkpointForm, gateType: e.target.value as GateCheckpoint["gateType"] })
                }
                className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
              >
                <option value="MAIN">Main Entrance</option>
                <option value="PEDESTRIAN">Pedestrian</option>
                <option value="HOSTEL">Hostel Wing</option>
                <option value="VEHICLE">Vehicle Entry</option>
                <option value="SERVICE">Service / Goods</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Status</label>
              <select
                value={checkpointForm.status}
                onChange={(e) =>
                  setCheckpointForm({ ...checkpointForm, status: e.target.value as GateCheckpoint["status"] })
                }
                className="w-full text-xs h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B]"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Campus Location / Wing</label>
            <Input
              value={checkpointForm.location}
              onChange={(e) => setCheckpointForm({ ...checkpointForm, location: e.target.value })}
              placeholder="e.g. North Perimeter / Admin Block"
              className="text-xs h-9"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <Button type="button" variant="outline" onClick={() => setIsCheckpointModalOpen(false)} className="text-xs h-9">
              Cancel
            </Button>
            <Button type="submit" className="bg-[#123B5A] hover:bg-[#0F2E4A] text-white text-xs h-9">
              {editingCheckpointId ? "Save Changes" : "Create Checkpoint"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
