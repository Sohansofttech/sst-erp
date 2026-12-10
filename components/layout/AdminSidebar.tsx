"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { cn } from "@/lib/utils";
import { InstitutionLogo } from "@/components/shared/InstitutionLogo";
import { AccountantSidebar } from "./AccountantSidebar";
import { getTerminology, isFeatureEnabled } from "@/lib/institution-type-config";
import {
  getRoleLandingRoute,
  hasPermission,
  isDepartmentalRole,
  PERMISSIONS,
  ROLE_LABELS,
} from "@/lib/security/rbac";
import {
  LayoutDashboard,
  Settings,
  GraduationCap,
  Calendar,
  BookOpen,
  Building,
  Building2,
  Layers,
  BookMarked,
  UserPlus,
  Users,
  HeartHandshake,
  Briefcase,
  ShieldAlert,
  Clock,
  CalendarCheck,
  FileSpreadsheet,
  Award,
  TrendingUp,
  FileText,
  CreditCard,
  Home,
  Bus,
  CalendarDays,
  Shield,
  MessageSquare,
  CheckSquare,
  History,
  ChevronDown,
  Sparkles,
  HelpCircle,
  ReceiptText,
  Bed,
  DoorOpen,
  Wrench,
  ClipboardList,
  BarChart3,
  Users2,
  Key,
  AlertTriangle,
  Bell,
} from "lucide-react";

export interface AcademicNavItem {
  href: string;
  label: string;
  iconName: "Calendar" | "Building" | "BookOpen" | "Layers" | "BookMarked";
}

export function getVisibleAcademicNavItems(divType: string): AcademicNavItem[] {
  if (divType === "ALL") return [];

  const items: AcademicNavItem[] = [
    { href: "/admin/academics/academic-years", label: "Academic Years", iconName: "Calendar" },
  ];

  if (divType === "COLLEGE" || divType === "ACADEMY") {
    items.push({ href: "/admin/academics/departments", label: "Departments", iconName: "Building" });
  }

  if (divType === "COLLEGE") {
    items.push({ href: "/admin/academics/courses", label: "Programs & Courses", iconName: "BookOpen" });
  }

  items.push({ href: "/admin/academics/classes", label: "Classes & Sections", iconName: "Layers" });

  if (divType !== "MONTESSORI") {
    items.push({ href: "/admin/academics/subjects", label: "Subject Master", iconName: "BookMarked" });
  }

  return items;
}

interface AdminSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  userRole?: string;
  userPermissions?: string[];
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  isOpen,
  onClose,
  userRole,
  userPermissions = [],
}) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const cleanFeePath = (pathname || "/").replace(/\/+$/, "") || "/";
  const feeTabParam = (searchParams?.get("tab") || "").toLowerCase();
  const feeViewParam = (searchParams?.get("view") || "").toLowerCase();
  const reportTypeParam = (searchParams?.get("type") || "").toLowerCase();
  const isDeptOfflineCounterActive =
    cleanFeePath === "/admin/fees" && feeTabParam === "collection" && feeViewParam === "counter";
  const isDeptFinanceHeaderActive =
    cleanFeePath === "/admin/fees" && feeTabParam === "" && feeViewParam !== "counter";
  const isHostelHeaderActive = cleanFeePath === "/admin/hostel" && feeTabParam === "";
  const isHostelSubItemActive = (href: string) => {
    const [itemPath, itemQuery] = href.split("?");
    if (itemQuery) {
      const params = new URLSearchParams(itemQuery);
      const tab = (params.get("tab") || "").toLowerCase();
      const type = (params.get("type") || "").toLowerCase();
      if (tab) return cleanFeePath === itemPath && feeTabParam === tab;
      if (type) return cleanFeePath === itemPath && reportTypeParam === type;
    }
    return cleanFeePath === itemPath;
  };
  const { profile, activeAcademicYear, isAcademicYearsLoading, institutionKind } = useInstitution();
  const isRoleResolved = Boolean(userRole && userRole.trim().length > 0);
  const isAccountant = isRoleResolved && (userRole || "").toUpperCase() === "ACCOUNTANT";
  const isDeptStaff = isRoleResolved && isDepartmentalRole(userRole);
  const homeHref = !isRoleResolved ? "/admin" : isDeptStaff ? getRoleLandingRoute(userRole) : "/admin";
  const badgeText = !isRoleResolved
    ? "..."
    : isDeptStaff
    ? ROLE_LABELS[(userRole || "").toUpperCase()] || "Staff"
    : "Admin";
  const { activeDivision, activeDivisionId } = useDivision();
  const divType = activeDivisionId === ALL_DIVISIONS_ID ? "ALL" : (activeDivision?.type ?? "COLLEGE");
  const [academicsOpen, setAcademicsOpen] = useState(
    pathname.startsWith("/admin/academics") || pathname === "/admin"
  );
  const institutionInitials = React.useMemo(() => {
    const trimmed = (profile?.name || "").trim();
    if (!trimmed) return "ERP";
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].substring(0, 3).toUpperCase();
    const STOP_WORDS = new Set(["OF", "AND", "&", "THE", "FOR", "IN", "AT"]);
    const meaningfulParts = parts.filter((p) => !STOP_WORDS.has(p.toUpperCase()));
    const targetParts = meaningfulParts.length >= 2 ? meaningfulParts : parts;
    return targetParts.slice(0, 3).map((p) => p[0]).join("").toUpperCase();
  }, [profile?.name]);

  const isAcademicsActive = pathname.startsWith("/admin/academics");
  const terms = getTerminology(institutionKind);
  const showDepartments = isFeatureEnabled(institutionKind, "departments");
  const showInternalAssessment = isFeatureEnabled(institutionKind, "internalAssessment");
  const showPromotions = isFeatureEnabled(institutionKind, "promotions");
  const showHostel = isFeatureEnabled(institutionKind, "hostel");
  const visibleAcademicItems = getVisibleAcademicNavItems(divType).filter(
    (item) => item.href !== "/admin/academics/departments" || showDepartments
  );

  const campusServiceLinks = [
    { href: "/admin/roles-permissions", label: "Roles & Permissions", icon: ShieldAlert },
    { href: "/admin/subscriptions", label: "Subscription Center", icon: CreditCard },
    { href: "/admin/transport", label: "Transport", icon: Bus },
    { href: "/admin/events", label: "Events & Resources", icon: CalendarDays },
    { href: "/admin/gate-management", label: "Gate Management", icon: Shield },
    { href: "/admin/communication", label: "Communication", icon: MessageSquare },
    { href: "/admin/feedback", label: "Grievances & Feedback", icon: HeartHandshake },
    { href: "/admin/approvals", label: "Approvals", icon: CheckSquare },
    { href: "/admin/audit-logs", label: "Audit Logs", icon: History },
    { href: "/admin/support", label: "Support & Helpdesk", icon: HelpCircle },
  ];

  if (isAccountant) {
    return (
      <AccountantSidebar
        isOpen={isOpen}
        onClose={onClose}
        userRole={userRole}
        userPermissions={userPermissions}
      />
    );
  }

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar Panel - Fixed Deep Navy Blue Vertical Sidebar */}
      <aside
        className={cn(
          "fixed top-0 bottom-0 left-0 z-50 w-64 bg-[var(--admin-sidebar-bg,#123B5A)] text-[var(--admin-sidebar-text,#FFFFFF)] flex flex-col transition-transform duration-300 ease-in-out shadow-xl",
          "lg:static lg:h-full lg:shrink-0 lg:translate-x-0",
          isOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Brand / Logo Area (Fixed Top) */}
        <div className="flex items-center justify-between h-16 px-5 border-b border-white/10 bg-black/20 shrink-0">
          <Link href={homeHref} className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--admin-accent,#F5A000)] flex items-center justify-center font-black text-[var(--admin-primary-btn-text,#FFFFFF)] text-xs shadow-xs shrink-0 overflow-hidden">
              <InstitutionLogo
                logoUrl={profile?.logoUrl}
                institutionName={profile?.name || "Institution"}
                className="w-full h-full object-contain p-1"
                fallback={institutionInitials}
              />
            </div>
            <div className="min-w-0">
              <span className="text-sm font-extrabold tracking-wide text-[var(--admin-sidebar-text,#FFFFFF)] block leading-tight truncate" title={profile?.name || "Campus Portal"}>
                {profile?.name || "Campus Portal"}
              </span>
              <span className="text-[10px] uppercase font-bold text-[#8EA4C2] tracking-wider block truncate">
                {profile?.code ? `${profile.code} • ${badgeText}` : `Portal • ${badgeText}`}
              </span>
            </div>
          </Link>
          <span className="text-[10px] font-semibold bg-[var(--admin-accent,#F5A000)]/30 text-white border border-white/30 px-1.5 py-0.5 rounded shrink-0">
            {badgeText}
          </span>
        </div>

        {/* Navigation Items (Scrollable independently with white icons and text) */}
        <div className="sst-sidebar-nav flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {!isRoleResolved ? (
            <div className="space-y-2 px-2 py-2" aria-label="Loading navigation">
              <div className="h-7 rounded-lg bg-white/10 animate-pulse" />
              <div className="h-7 rounded-lg bg-white/10 animate-pulse" />
              <div className="h-7 rounded-lg bg-white/10 animate-pulse" />
            </div>
          ) : isDeptStaff ? (
            <>
              <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                Department Workspace
              </div>

              {hasPermission(userPermissions, PERMISSIONS.ADMISSIONS_READ, userRole) && (
                <div className="space-y-0.5">
                  <Link
                    href="/admin/admissions"
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                      pathname.startsWith("/admin/admissions")
                        ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                        : "text-white hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <UserPlus className="w-4 h-4 shrink-0 text-white" />
                    <span>Admissions Portal</span>
                  </Link>
                  <div className="ml-4 pl-3 border-l border-white/10 space-y-0.5 py-0.5">
                    {[
                      { href: "/admin/admissions?tab=overview", label: "Overview" },
                      { href: "/admin/admissions?tab=applications", label: "Applications" },
                      { href: "/admin/admissions?tab=documents", label: "Document Verification" },
                      { href: "/admin/admissions?tab=followups", label: "Follow-ups" },
                      { href: "/admin/admissions?tab=history", label: "Admission History" },
                    ].map((sub) => (
                      <Link
                        key={sub.href}
                        href={sub.href}
                        onClick={onClose}
                        className="block px-2.5 py-1 rounded-md text-[11px] text-[#E2E8F0] hover:bg-white/10 hover:text-white transition-colors"
                      >
                        {sub.label}
                      </Link>
                    ))}
                    {hasPermission(userPermissions, PERMISSIONS.STUDENTS_IMPORT, userRole) && (
                      <Link
                        href="/admin/students/import"
                        onClick={onClose}
                        className={cn(
                          "block px-2.5 py-1 rounded-md text-[11px] transition-colors",
                          pathname.startsWith("/admin/students/import")
                            ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold"
                            : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                        )}
                      >
                        Bulk Import Students
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {hasPermission(userPermissions, PERMISSIONS.FEES_READ, userRole) && (
                <div className="space-y-0.5">
                  <Link
                    href="/admin/fees"
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                      isDeptFinanceHeaderActive
                        ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                        : "text-white hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <CreditCard className="w-4 h-4 shrink-0 text-white" />
                    <span>Finance &amp; Accounts</span>
                  </Link>
                  <div className="ml-4 pl-3 border-l border-white/10 space-y-0.5 py-0.5">
                    {[
                      { href: "/admin/fees?tab=overview", label: "Overview", active: cleanFeePath === "/admin/fees" && feeTabParam === "overview" },
                      { href: "/admin/fees?tab=structures", label: "Fee Structures", active: cleanFeePath === "/admin/fees" && feeTabParam === "structures" },
                      { href: "/admin/fees?tab=collection", label: "Fee Collection", active: cleanFeePath === "/admin/fees" && feeTabParam === "collection" && feeViewParam !== "counter" },
                      { href: "/admin/fees?tab=invoices", label: "Invoices", active: cleanFeePath === "/admin/fees" && feeTabParam === "invoices" },
                      { href: "/admin/fees?tab=receipts", label: "Payments & Receipts", active: cleanFeePath === "/admin/fees" && feeTabParam === "receipts" },
                      { href: "/admin/fees?tab=concessions", label: "Concessions", active: cleanFeePath === "/admin/fees" && feeTabParam === "concessions" },
                      { href: "/admin/fees?tab=refunds", label: "Refunds", active: cleanFeePath === "/admin/fees" && feeTabParam === "refunds" },
                    ].map((sub) => (
                      <Link
                        key={sub.href}
                        href={sub.href}
                        onClick={onClose}
                        className={cn(
                          "block px-2.5 py-1 rounded-md text-[11px] transition-colors",
                          sub.active
                            ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                            : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                        )}
                      >
                        {sub.label}
                      </Link>
                    ))}
                    {hasPermission(userPermissions, PERMISSIONS.REPORTS_FINANCE, userRole) && (
                      <Link
                        href="/admin/reports?type=finance"
                        onClick={onClose}
                        className={cn(
                          "block px-2.5 py-1 rounded-md text-[11px] transition-colors",
                          cleanFeePath.startsWith("/admin/reports") && reportTypeParam !== "expenses"
                            ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                            : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                        )}
                      >
                        Financial Reports
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {hasPermission(userPermissions, PERMISSIONS.EXPENSE_READ, userRole) && (
                <div className="space-y-0.5">
                  <Link
                    href="/admin/expenses"
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                      pathname.startsWith("/admin/expenses")
                        ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                        : "text-white hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <ReceiptText className="w-4 h-4 shrink-0 text-white" />
                    <span>Expenses</span>
                  </Link>
                  {hasPermission(userPermissions, PERMISSIONS.EXPENSE_REPORT, userRole) && (
                    <div className="ml-4 pl-3 border-l border-white/10 space-y-0.5 py-0.5">
                      <Link
                        href="/admin/expenses?view=reports"
                        onClick={onClose}
                        className="block px-2.5 py-1 rounded-md text-[11px] text-[#E2E8F0] hover:bg-white/10 hover:text-white transition-colors"
                      >
                        Expense Reports
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {hasPermission(userPermissions, PERMISSIONS.HOSTEL_READ, userRole) && (
                <div className="space-y-0.5">
                  <Link
                    href="/admin/hostel"
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                      isHostelHeaderActive
                        ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                        : "text-white hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <Home className="w-4 h-4 shrink-0 text-white" />
                    <span>Hostel Management</span>
                  </Link>
                  <div className="ml-4 pl-3 border-l border-white/10 space-y-0.5 py-0.5">
                    {/* CORE HOSTEL MANAGEMENT */}
                    <div className="pt-2">
                      <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                        CORE HOSTEL MANAGEMENT
                      </span>
                      {[
                        { href: "/admin/hostel?tab=overview", label: "Dashboard", icon: LayoutDashboard },
                        { href: "/admin/hostel/blocks", label: "Buildings & Rooms", icon: Building2 },
                        { href: "/admin/hostel?tab=allocations", label: "Bed Allocations", icon: Bed },
                        { href: "/admin/hostel?tab=attendance", label: "Attendance", icon: CalendarCheck },
                      ].map((sub) => (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          onClick={onClose}
                          className={cn(
                            "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                            isHostelSubItemActive(sub.href)
                              ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                              : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                          )}
                        >
                          <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                          <span>{sub.label}</span>
                        </Link>
                      ))}
                    </div>

                    {/* STUDENT SERVICES */}
                    <div className="pt-2">
                      <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                        STUDENT SERVICES
                      </span>
                      {[
                        { href: "/admin/hostel/inout", label: "Student In/Out", icon: DoorOpen },
                        { href: "/admin/hostel/leave", label: "Leave & Outpass", icon: ClipboardList },
                        { href: "/admin/hostel/maintenance", label: "Maintenance Requests", icon: Wrench },
                        { href: "/admin/hostel?tab=visitors", label: "Visitor Management", icon: Users2 },
                      ].map((sub) => (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          onClick={onClose}
                          className={cn(
                            "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                            isHostelSubItemActive(sub.href)
                              ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                              : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                          )}
                        >
                          <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                          <span>{sub.label}</span>
                        </Link>
                      ))}
                    </div>

                    {/* HOSTEL OPERATIONS */}
                    <div className="pt-2">
                      <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                        HOSTEL OPERATIONS
                      </span>
                      {[
                        { href: "/admin/hostel?tab=rules", label: "Rules & Discipline", icon: AlertTriangle },
                        { href: "/admin/hostel?tab=inventory", label: "Inventory & Assets", icon: Key },
                        { href: "/admin/hostel?tab=notifications", label: "Notifications", icon: Bell },
                        { href: "/admin/hostel?tab=team", label: "Department Team", icon: Users },
                      ].map((sub) => (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          onClick={onClose}
                          className={cn(
                            "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                            isHostelSubItemActive(sub.href)
                              ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                              : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                          )}
                        >
                          <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                          <span>{sub.label}</span>
                        </Link>
                      ))}
                    </div>

                    {/* REPORTS & INTEGRATIONS */}
                    <div className="pt-2 pb-1">
                      <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                        REPORTS & INTEGRATIONS
                      </span>
                      {[
                        { href: "/admin/reports?type=hostel", label: "Hostel Reports", icon: BarChart3 },
                        { href: "/admin/hostel?tab=biometric", label: "Biometric Sync", icon: Wrench },
                      ].map((sub) => (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          onClick={onClose}
                          className={cn(
                            "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                            isHostelSubItemActive(sub.href)
                              ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                              : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                          )}
                        >
                          <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                          <span>{sub.label}</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {hasPermission(userPermissions, PERMISSIONS.TRANSPORT_READ, userRole) && (
                <div className="space-y-0.5">
                  <Link
                    href="/admin/transport"
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                      pathname.startsWith("/admin/transport")
                        ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                        : "text-white hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <Bus className="w-4 h-4 shrink-0 text-white" />
                    <span>Transport Management</span>
                  </Link>
                  <div className="ml-4 pl-3 border-l border-white/10 space-y-0.5 py-0.5">
                    {[
                      { href: "/admin/transport?tab=overview", label: "Overview" },
                      { href: "/admin/transport?tab=fleet", label: "Vehicles & Drivers" },
                      { href: "/admin/transport?tab=routes", label: "Routes & Stops" },
                      { href: "/admin/transport?tab=allocations", label: "Allocations" },
                      { href: "/admin/transport?tab=maintenance", label: "Maintenance & Reports" },
                    ].map((sub) => (
                      <Link
                        key={sub.href}
                        href={sub.href}
                        onClick={onClose}
                        className="block px-2.5 py-1 rounded-md text-[11px] text-[#E2E8F0] hover:bg-white/10 hover:text-white transition-colors"
                      >
                        {sub.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {hasPermission(userPermissions, PERMISSIONS.STUDENTS_READ, userRole) && (
                <>
                  <div className="pt-3 px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                    Shared Directory
                  </div>
                  <Link
                    href="/admin/students"
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                      pathname === "/admin/students" ||
                        (pathname.startsWith("/admin/students/") &&
                          !pathname.startsWith("/admin/students/import"))
                        ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                        : "text-white hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <Users className="w-4 h-4 shrink-0 text-white" />
                    <span>Student Directory (Read-Only)</span>
                  </Link>
                  {hasPermission(userPermissions, PERMISSIONS.FEES_READ, userRole) && (
                    <Link
                      href="/admin/fees?tab=collection&view=counter"
                      onClick={onClose}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                        isDeptOfflineCounterActive
                          ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                          : "text-white hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <CreditCard className="w-4 h-4 shrink-0 text-white" />
                      <span>Offline Fee Counter</span>
                    </Link>
                  )}
                </>
              )}
            </>
          ) : (
            <>
          {/* Section: Main Administration */}
          <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
            Main Administration
          </div>

          {/* 1. Dashboard */}
          <Link
            href="/admin"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname === "/admin"
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <LayoutDashboard className="w-4 h-4 shrink-0 text-white" />
            <span>Dashboard</span>
          </Link>

          {/* 2. Institution Settings */}
          <Link
            href="/admin/settings"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname === "/admin/settings"
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <Settings className="w-4 h-4 shrink-0 text-white" />
            <span>Institution Settings</span>
          </Link>

          {/* 3. Educational Divisions */}
          <Link
            href="/admin/divisions"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/divisions")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <Building2 className="w-4 h-4 shrink-0 text-white" />
            <span>Educational Divisions</span>
          </Link>

          {/* 4. Academics Collapsible Group (Adaptive per division type, full admins only) */}
          {!isDeptStaff && visibleAcademicItems.length > 0 && (
            <div>
              <button
                onClick={() => setAcademicsOpen(!academicsOpen)}
                className={cn(
                  "w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                  isAcademicsActive
                    ? "bg-[#16466C] text-white"
                    : "text-white hover:bg-white/10 hover:text-white"
                )}
              >
                <div className="flex items-center gap-3">
                  <GraduationCap className="w-4 h-4 shrink-0 text-white" />
                  <span>Academics</span>
                </div>
                <ChevronDown
                  className={cn(
                    "w-3.5 h-3.5 text-white/80 transition-transform duration-200",
                    academicsOpen && "rotate-180"
                  )}
                />
              </button>

              {academicsOpen && (
                <div className="mt-1 ml-4 pl-3 border-l border-white/10 space-y-1">
                  {visibleAcademicItems.map((item) => {
                    const IconComponent =
                      item.iconName === "Calendar"
                        ? Calendar
                        : item.iconName === "Building"
                        ? Building
                        : item.iconName === "BookOpen"
                        ? BookOpen
                        : item.iconName === "Layers"
                        ? Layers
                        : BookMarked;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={onClose}
                        className={cn(
                          "flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                          pathname.startsWith(item.href)
                            ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold"
                            : "text-[#F1F5F9] hover:bg-white/10 hover:text-white"
                        )}
                      >
                        <IconComponent className="w-3.5 h-3.5 text-white shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Section: People & Workload (Exact 7 top-level entries, no nested submenus) */}
          <div className="pt-3 px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
            People & Workload
          </div>

          {/* 1. Admissions */}
          {hasPermission(userPermissions, PERMISSIONS.ADMISSIONS_READ, userRole) && (
            <Link
              href="/admin/admissions"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                pathname.startsWith("/admin/admissions")
                  ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                  : "text-white hover:bg-white/10 hover:text-white"
              )}
            >
              <UserPlus className="w-4 h-4 shrink-0 text-white" />
              <span>Admissions</span>
            </Link>
          )}

          {/* 2. Students */}
          <Link
            href="/admin/students"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/students")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <Users className="w-4 h-4 shrink-0 text-white" />
            <span>{terms.learners}</span>
          </Link>

          {/* 3. Guardians */}
          <Link
            href="/admin/guardians"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/guardians")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <HeartHandshake className="w-4 h-4 shrink-0 text-white" />
            <span>Guardians</span>
          </Link>

          {/* 4. Faculty & Staff */}
          <Link
            href="/admin/staff"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/staff")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <Briefcase className="w-4 h-4 shrink-0 text-white" />
            <span>{terms.staffNav}</span>
          </Link>

          {/* 5. Accountant */}
          {hasPermission(userPermissions, PERMISSIONS.FEES_READ, userRole) && (
            <Link
              href="/admin/fees"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                pathname.startsWith("/admin/fees")
                  ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                  : "text-white hover:bg-white/10 hover:text-white"
              )}
            >
              <CreditCard className="w-4 h-4 shrink-0 text-white" />
              <span>Accountant</span>
            </Link>
          )}

          {/* 5A. Expenses */}
          {hasPermission(userPermissions, PERMISSIONS.EXPENSE_READ, userRole) && (
            <Link
              href="/admin/expenses"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                pathname.startsWith("/admin/expenses")
                  ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                  : "text-white hover:bg-white/10 hover:text-white"
              )}
            >
              <ReceiptText className="w-4 h-4 shrink-0 text-white" />
              <span>Expenses</span>
            </Link>
          )}

          {/* 6. Warden - Full Warden Portal Navigation */}
          {hasPermission(userPermissions, PERMISSIONS.HOSTEL_READ, userRole) && (
            <div className="space-y-0.5">
              <Link
                href="/admin/hostel"
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                  isHostelHeaderActive
                    ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                    : "text-white hover:bg-white/10 hover:text-white"
                )}
              >
                <Home className="w-4 h-4 shrink-0 text-white" />
                <span>Warden Portal</span>
              </Link>
              <div className="ml-4 pl-3 border-l border-white/10 space-y-0.5 py-0.5">
                {/* CORE HOSTEL MANAGEMENT */}
                <div className="pt-2">
                  <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                    CORE HOSTEL MANAGEMENT
                  </span>
                  {[
                    { href: "/admin/hostel?tab=overview", label: "Dashboard", icon: LayoutDashboard },
                    { href: "/admin/hostel/blocks", label: "Buildings & Rooms", icon: Building2 },
                    { href: "/admin/hostel?tab=allocations", label: "Bed Allocations", icon: Bed },
                    { href: "/admin/hostel/attendance", label: "Attendance", icon: CalendarCheck },
                  ].map((sub) => (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      onClick={onClose}
                      className={cn(
                        "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                        isHostelSubItemActive(sub.href)
                          ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                          : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                      <span>{sub.label}</span>
                    </Link>
                  ))}
                </div>

                {/* STUDENT SERVICES */}
                <div className="pt-2">
                  <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                    STUDENT SERVICES
                  </span>
                  {[
                    { href: "/admin/hostel/inout", label: "Student In/Out", icon: DoorOpen },
                    { href: "/admin/hostel/leave", label: "Leave & Outpass", icon: ClipboardList },
                    { href: "/admin/hostel/maintenance", label: "Maintenance Requests", icon: Wrench },
                    { href: "/admin/hostel?tab=visitors", label: "Visitor Management", icon: Users2 },
                  ].map((sub) => (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      onClick={onClose}
                      className={cn(
                        "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                        isHostelSubItemActive(sub.href)
                          ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                          : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                      <span>{sub.label}</span>
                    </Link>
                  ))}
                </div>

                {/* HOSTEL OPERATIONS */}
                <div className="pt-2">
                  <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                    HOSTEL OPERATIONS
                  </span>
                  {[
                    { href: "/admin/hostel?tab=rules", label: "Rules & Discipline", icon: AlertTriangle },
                    { href: "/admin/hostel?tab=inventory", label: "Inventory & Assets", icon: Key },
                    { href: "/admin/hostel?tab=notifications", label: "Notifications", icon: Bell },
                    { href: "/admin/hostel?tab=team", label: "Department Team", icon: Users },
                  ].map((sub) => (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      onClick={onClose}
                      className={cn(
                        "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                        isHostelSubItemActive(sub.href)
                          ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                          : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                      <span>{sub.label}</span>
                    </Link>
                  ))}
                </div>

                {/* REPORTS & INTEGRATIONS */}
                <div className="pt-2 pb-1">
                  <span className="block px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
                    REPORTS & INTEGRATIONS
                  </span>
                  {[
                    { href: "/admin/reports?type=hostel", label: "Hostel Reports", icon: BarChart3 },
                    { href: "/admin/hostel?tab=biometric", label: "Biometric Sync", icon: Wrench },
                  ].map((sub) => (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      onClick={onClose}
                      className={cn(
                        "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors",
                        isHostelSubItemActive(sub.href)
                          ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                          : "text-[#E2E8F0] hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <sub.icon className="w-3.5 h-3.5 text-white shrink-0" />
                      <span>{sub.label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 7. Transport Manager */}
          {hasPermission(userPermissions, PERMISSIONS.TRANSPORT_READ, userRole) && (
            <Link
              href="/admin/transport"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                pathname.startsWith("/admin/transport")
                  ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                  : "text-white hover:bg-white/10 hover:text-white"
              )}
            >
              <Bus className="w-4 h-4 shrink-0 text-white" />
              <span>Transport Manager</span>
            </Link>
          )}

          {/* Section: Academic Operations */}
          <div className="pt-3 px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
            Academic Operations
          </div>

          {/* 9. Timetable */}
          <Link
            href="/admin/timetable"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/timetable")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <Clock className="w-4 h-4 shrink-0 text-white" />
            <span>Timetable</span>
          </Link>

          {/* 10. Attendance */}
          <Link
            href="/admin/attendance"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/attendance")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <CalendarCheck className="w-4 h-4 shrink-0 text-white" />
            <span>Attendance</span>
          </Link>

          {/* 11. Examinations */}
          <Link
            href="/admin/examinations"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/examinations")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0 text-white" />
            <span>Examinations</span>
          </Link>

          {/* 12. Internal Assessment (IA) - College only */}
          {showInternalAssessment && (
          <Link
            href="/admin/ia"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/ia")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <Award className="w-4 h-4 shrink-0 text-white" />
            <span>Internal Assessment</span>
          </Link>
          )}

          {/* 13. Results */}
          <Link
            href="/admin/results"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/results")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <GraduationCap className="w-4 h-4 shrink-0 text-white" />
            <span>Results & Grading</span>
          </Link>

          {/* 14. Promotions */}
          {showPromotions && (
          <Link
            href="/admin/promotions"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/promotions")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <TrendingUp className="w-4 h-4 shrink-0 text-white" />
            <span>{institutionKind === "SCHOOL" ? "Class Promotions" : "Student Promotions"}</span>
          </Link>
          )}

          {/* 15. Certificates */}
          <Link
            href="/admin/certificates"
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
              pathname.startsWith("/admin/certificates")
                ? "bg-[var(--admin-active-nav,#F5A000)] text-white shadow-xs"
                : "text-white hover:bg-white/10 hover:text-white"
            )}
          >
            <FileText className="w-4 h-4 shrink-0 text-white" />
            <span>Certificates</span>
          </Link>

          {/* Section: Campus Services & Administration */}
          <div className="pt-3 px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8EA4C2]">
            Campus Services & Administration
          </div>

          {/* Campus Services Links (Real Functional Modules) */}
          {campusServiceLinks.map((item) => {
            const Icon = item.icon;
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-lg text-xs transition-colors",
                  isActive
                    ? "bg-[var(--admin-active-nav,#F5A000)] text-white font-semibold shadow-xs"
                    : "text-white hover:bg-white/10 hover:text-white"
                )}
              >
                <Icon className="w-4 h-4 shrink-0 text-white" />
                <span>{item.label}</span>
              </Link>
            );
          })}
            </>
          )}
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-white/10 bg-black/20 text-[11px] text-[#8EA4C2] shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#F5A000]" />
            <span className="font-semibold text-white">Academic Year</span>
          </div>
          <p className="text-[10px] text-[#8EA4C2] mt-0.5 truncate" title={activeAcademicYear?.name}>
            {isAcademicYearsLoading
              ? "Loading..."
              : activeAcademicYear
              ? `AY ${activeAcademicYear.name}`
              : "No Academic Year Set"}
          </p>
        </div>
      </aside>
    </>
  );
};
