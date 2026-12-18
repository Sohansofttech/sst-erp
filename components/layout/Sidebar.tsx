"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { clearClientSessionCache } from "@/lib/auth/client-session";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { InstitutionLogo } from "@/components/shared/InstitutionLogo";
import {
  LayoutDashboard,
  GraduationCap,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  Award,
  CreditCard,
  BookOpen,
  Building2,
  CalendarDays,
  CircleDollarSign,
  FileText,
  ShieldCheck,
  AlertTriangle,
  Package,
  Users2,
  MessageSquare,
  X,
  LogOut,
  ClipboardList,
  Bell,
} from "lucide-react";

interface SidebarProps {
  portalType?: "STUDENT" | "PARENT" | "INSTITUTION_ADMIN" | "SUPER_ADMIN" | "SECURITY";
  isOpen: boolean;
  onClose: () => void;
  selectedChildId?: string;
  userFullName?: string;
  userEmail?: string;
  institutionName?: string;
  institutionType?: string | null;
  institutionLogo?: string | null;
  userAvatarUrl?: string | null;
}

export const Sidebar: React.FC<SidebarProps> = ({
  portalType,
  isOpen,
  onClose,
  userFullName,
  userEmail,
  institutionName: propInstitutionName,
  institutionType,
  institutionLogo,
  userAvatarUrl,
}) => {
  const pathname = usePathname();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const userRole = portalType || "STUDENT";
  const institutionName = propInstitutionName || "Campus Portal";
  const userInfo = {
    fullName: userFullName || "User",
    email: userEmail || "user@campus.portal",
  };
  const [avatarOverride, setAvatarOverride] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const handleAvatarUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<{ avatarUrl?: string | null }>;
      setAvatarOverride(customEvent.detail?.avatarUrl ?? null);
    };
    window.addEventListener("studentAvatarUpdated", handleAvatarUpdated);
    return () => {
      window.removeEventListener("studentAvatarUpdated", handleAvatarUpdated);
    };
  }, []);

  const effectiveAvatarUrl =
    avatarOverride !== undefined ? avatarOverride : userAvatarUrl;

  const isParent = userRole === "PARENT";
  const isInstitutionAdmin = userRole === "INSTITUTION_ADMIN";
  const isSecurity = userRole === "SECURITY";

  // Role-Aware Navigation: Separated Parent-Specific vs Student-Specific routes
  const studentNavItems = [
    { label: "Dashboard", href: "/student/dashboard", icon: LayoutDashboard },
    { label: "Academic History", href: "/student/academic-history", icon: GraduationCap },
    { label: "Timetable", href: "/student/timetable", icon: Calendar },
    { label: "Attendance & In/Out", href: "/student/attendance", icon: CheckCircle2 },
    { label: "Internal Assessment", href: "/student/assessments", icon: FileSpreadsheet, collegeOnly: true },
    { label: "Examinations & Results", href: "/student/examinations", icon: Award },
    { label: "Fees & Receipts", href: "/student/fees", icon: CreditCard },
    { label: "LMS & Assignments", href: "/student/lms", icon: BookOpen },
    { label: "Library", href: "/student/library", icon: BookOpen, schoolOnly: true },
    { label: "Certificates & Downloads", href: "/student/certificates", icon: FileText, schoolOnly: true },
    { label: "Campus Services", href: "/student/campus-services", icon: Building2 },
    { label: "Mentoring & Log Book", href: "/student/mentoring", icon: Users2, collegeOnly: true },
    { label: "Feedback & Inquiries", href: "/student/feedback", icon: MessageSquare },
  ];

  const parentNavItems = [
    { label: "Dashboard", href: "/parent/dashboard", icon: LayoutDashboard },
    { label: "Child Attendance", href: "/parent/attendance", icon: CheckCircle2 },
    { label: "Timetable & Schedule", href: "/parent/timetable", icon: Calendar },
    { label: "Homework & Assignments", href: "/parent/homework", icon: ClipboardList, schoolOnly: true },
    { label: "Study Materials", href: "/parent/study-materials", icon: BookOpen, schoolOnly: true },
    { label: "Exam Schedule", href: "/parent/examinations", icon: CalendarDays, schoolOnly: true },
    { label: "Exam Results", href: "/parent/results", icon: Award },
    { label: "Notices & PTM", href: "/parent/notices", icon: Bell, schoolOnly: true },
    { label: "Fees & Invoices", href: "/parent/fees", icon: CreditCard },
    { label: "Faculty Mentoring", href: "/parent/mentoring", icon: Users2 },
    { label: "Requests & Inquiries", href: "/parent/requests", icon: MessageSquare },
  ];

  const securityNavItems = [
    { label: "Dashboard", href: "/security/dashboard", icon: LayoutDashboard },
    { label: "Visitor Passes", href: "/security/visitors", icon: Users2 },
    { label: "Campus Logs", href: "/security/campus-logs", icon: FileText },
    { label: "Security Reports", href: "/security/reports", icon: FileText },
  ];

  // Navigation items for Subscription Center (Super Admin)
  const subscriptionNavItems = [
    { label: "Overview", href: "/subscriptions", icon: LayoutDashboard },
    { label: "Subscription Plans", href: "/subscriptions/plans", icon: Package },
    { label: "Institution Subscriptions", href: "/subscriptions/institutions", icon: Building2 },
    { label: "Payments & Transactions", href: "/subscriptions/payments", icon: CreditCard },
    { label: "Invoices & Receipts", href: "/subscriptions/invoices", icon: FileText },
    { label: "Renewals & Upgrades", href: "/subscriptions/renewals", icon: CalendarDays },
    { label: "Revenue & Reports", href: "/subscriptions/reports", icon: CircleDollarSign },
  ];

  const navItems = pathname.startsWith("/subscriptions")
    ? isInstitutionAdmin
      ? subscriptionNavItems.filter(({ href }) =>
          href !== "/subscriptions/reports"
        )
      : subscriptionNavItems
    : isParent
      ? parentNavItems
      : userRole === "SECURITY"
        ? securityNavItems
        : studentNavItems;

  const isSchoolMode = isSchoolInstitution(institutionType);

  // Examinations & Results is strictly restricted to Student accounts (hidden from Parents).
  // College-only modules (Internal Assessment / Mentoring & Log Book) are hidden for SCHOOL institutions.
  // School-only ERP modules are hidden for non-SCHOOL institutions (College, Academy, Other).
  const displayNavItems = navItems.filter((item: any) => {
    if (isParent && item.href === "/student/examinations") {
      return false;
    }
    if (item.schoolOnly && !isSchoolMode) {
      return false;
    }
    if (isSchoolMode && item.collegeOnly) {
      return false;
    }
    return true;
  });

  const handleLogout = async () => {
    try {
      clearClientSessionCache();
      if (typeof window !== "undefined") {
        localStorage.removeItem("erp_token");
        localStorage.removeItem("erp_user");
        localStorage.removeItem("erp_institution_name");
        localStorage.removeItem("erp_institution");
        localStorage.removeItem("erp_active_child_id");
        localStorage.removeItem("sst_erp_inst_admin_profile");
        document.cookie = "erp_active_child=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      }
      await fetch("/api/auth/me", { method: "POST", credentials: "include" });
      router.replace("/login");
    } catch {
      router.replace("/login");
    }
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#0D2B42]/60 backdrop-blur-xs lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar Container - Deep Navy Vertical Sidebar matching Institution Admin */}
      <aside
        className={cn(
          "fixed top-0 bottom-0 left-0 z-50 w-64 bg-[var(--portal-sidebar-bg,#123B5A)] text-[var(--portal-sidebar-text,#FFFFFF)] flex flex-col transition-transform duration-300 ease-in-out shadow-xl",
          "lg:static lg:h-full lg:shrink-0 lg:translate-x-0",
          isOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Brand / Logo Area (Fixed Top, h-16 px-5) */}
        <div className="flex items-center justify-between h-16 px-5 border-b border-white/15 bg-black/15 shrink-0">
          <Link href={isParent ? "/parent/dashboard" : isSecurity ? "/security/dashboard" : "/student/dashboard"} className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--portal-accent,#F5A000)] text-[var(--portal-accent-text,#FFFFFF)] flex items-center justify-center font-black text-base shadow-xs shrink-0 overflow-hidden">
              <InstitutionLogo
                logoUrl={institutionLogo}
                institutionName={institutionName}
                className="w-full h-full object-contain p-1"
                fallback={<GraduationCap className="w-5 h-5" />}
              />
            </div>
            <div className="min-w-0">
              <span className="text-sm font-extrabold tracking-wide block leading-tight truncate" title={institutionName}>
                {institutionName}
              </span>
              <span className="text-[10px] uppercase font-bold text-white/65 tracking-wider block">
                {isInstitutionAdmin ? "Institution Admin" : isSecurity ? "Security Portal" : isParent ? "Parent Portal" : "Student Portal"}
              </span>
            </div>
          </Link>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] font-semibold bg-white/15 text-inherit border border-white/20 px-1.5 py-0.5 rounded">
              {isInstitutionAdmin ? "Institution Admin" : isSecurity ? "Security" : isParent ? "Parent" : "Student"}
            </span>
            <button data-icon-only="true"
              onClick={onClose}
              className="p-1 text-white/70 hover:text-white lg:hidden rounded-lg shrink-0 ml-1"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* User Profile Card */}
        <div className="p-2.5 mx-3 my-2.5 rounded-lg bg-white/[0.08] border border-white/15 flex items-center gap-2.5 shrink-0">
          <div className="relative w-8 h-8 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-[var(--portal-accent,#F5A000)] font-bold text-xs shrink-0 shadow-xs">
            {effectiveAvatarUrl ? (
              <img
                src={effectiveAvatarUrl}
                alt={userInfo.fullName}
                className="w-full h-full object-cover rounded-full"
              />
            ) : userInfo.fullName
              ? userInfo.fullName
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()
              : "ST"}
            <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 border border-[var(--portal-sidebar-bg,#123B5A)]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xs font-semibold text-white truncate" title={userInfo.fullName}>
              {userInfo.fullName}
            </h2>
            <p className="text-[11px] text-white/70 truncate" title={userInfo.email}>
              {userInfo.email}
            </p>
          </div>
        </div>

        {/* Navigation Items (px-3 py-3 space-y-1, px-3 py-2 rounded-lg text-xs font-semibold) */}
        <div className="sst-sidebar-nav flex-1 overflow-y-auto px-3 py-3 space-y-1">
          <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-white/60">
            {isInstitutionAdmin ? "Institution Administration" : isSecurity ? "Security Operations" : isParent ? "Parent Navigation" : "Academic Navigation"}
          </div>

          {displayNavItems.map((item) => {
            const Icon = item.icon;
            const isDashboardAlias =
              (item.href === "/student/dashboard" || item.href === "/parent/dashboard") &&
              (pathname === "/dashboard" || pathname === "/");
            const isActive =
              mounted &&
              (pathname === item.href ||
                isDashboardAlias ||
                Boolean(pathname?.startsWith(item.href + "/")));

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                onClick={() => {
                  if (typeof window !== "undefined" && window.innerWidth < 1024) onClose();
                }}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                  isActive
                    ? "bg-[var(--portal-active-nav,#F5A000)] text-[var(--portal-active-nav-text,#FFFFFF)] shadow-xs"
                    : "text-white/85 hover:bg-white/10 hover:text-white"
                )}
              >
                <Icon className={cn(
                  "w-4 h-4 shrink-0",
                  isActive
                    ? "text-[var(--portal-active-nav-text,#FFFFFF)]"
                    : "text-white/85"
                )} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>

        {/* Sidebar Footer with Session Sign Out (hidden for Student portal) */}
        {userRole !== "STUDENT" && (
        <div className="p-3 border-t border-white/15 shrink-0">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-white/80 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-white/80 group-hover:text-red-300" />
            <span>Sign Out Session</span>
          </button>
        </div>
        )}
      </aside>
    </>
  );
};
