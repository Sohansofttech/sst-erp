"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu, School, LogOut, Calendar, ChevronDown, KeyRound, Settings, User } from "lucide-react";
import { NotificationDropdown } from "../shared/NotificationDropdown";
import { Badge } from "../shared/Badge";
import { ChangePasswordModal } from "../shared/ChangePasswordModal";
import { InstitutionLogo } from "@/components/shared/InstitutionLogo";
import { clearClientSessionCache } from "@/lib/auth/client-session";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { StudentDivisionSwitcher } from "@/components/student/StudentDivisionSwitcher";
import { ParentChildDivisionSwitcher } from "@/components/parent/ParentChildDivisionSwitcher";

interface HeaderProps {
  portalType: "STUDENT" | "PARENT" | "INSTITUTION_ADMIN" | "SUPER_ADMIN" | "SECURITY";
  userFullName?: string;
  userRole?: string;
  userEmail?: string;
  userAvatarUrl?: string | null;
  institutionName?: string;
  institutionType?: string | null;
  institutionCode?: string | null;
  institutionLogo?: string | null;
  academicYearName?: string;
  selectedChildId?: string;
  onSelectChild?: (childId: string) => void;
  onMenuToggle: () => void;
}

export function getStudentSettingsHref(portalType: HeaderProps["portalType"]): string | null {
  return portalType === "STUDENT" ? "/student/settings" : null;
}

export const Header: React.FC<HeaderProps> = ({
  portalType,
  userFullName = "User",
  userRole = "STUDENT",
  userEmail,
  userAvatarUrl,
  institutionName = "Campus Portal",
  institutionType,
  institutionCode,
  institutionLogo,
  academicYearName,
  selectedChildId,
  onSelectChild,
  onMenuToggle,
}) => {
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [avatarOverride, setAvatarOverride] = useState<string | null | undefined>(undefined);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    };
    const handleAvatarUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<{ avatarUrl?: string | null }>;
      setAvatarOverride(customEvent.detail?.avatarUrl ?? null);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("studentAvatarUpdated", handleAvatarUpdated);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("studentAvatarUpdated", handleAvatarUpdated);
    };
  }, []);

  const effectiveAvatarUrl =
    avatarOverride !== undefined ? avatarOverride : userAvatarUrl;
  const studentSettingsHref = getStudentSettingsHref(portalType);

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
      }
      await fetch("/api/auth/me", { method: "POST", credentials: "include" });
      window.location.href = "/login";
    } catch {
      window.location.href = "/login";
    }
  };
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between h-16 px-4 md:px-6 bg-[var(--portal-card-bg,#FFFFFF)] border-b border-[#E2E8F0] shadow-xs shrink-0">
      {/* Left side: Mobile Toggle & Institution Breadcrumb */}
      <div className="flex items-center gap-3">
        <button data-icon-only="true"
          onClick={onMenuToggle}
          className="p-2 rounded-lg text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9] transition-colors cursor-pointer lg:hidden"
          aria-label="Toggle Navigation"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--portal-sidebar-bg,#123B5A)] text-[var(--portal-sidebar-text,#FFFFFF)] font-bold shadow-xs shrink-0 overflow-hidden">
            <InstitutionLogo
              logoUrl={institutionLogo}
              institutionName={institutionName}
              className="w-full h-full object-contain p-1"
              fallback={<School className="w-5 h-5" />}
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm md:text-base font-bold text-[var(--portal-primary-text,#1E293B)] leading-tight truncate max-w-[200px] sm:max-w-xs md:max-w-md" title={institutionName}>
              {institutionName}
            </h1>
            <p className="text-[11px] text-[var(--portal-secondary-text,#64748B)] font-medium hidden sm:block">
              {portalType === "INSTITUTION_ADMIN"
                ? "Institution Subscription Center"
                : portalType === "SUPER_ADMIN"
                  ? "Subscription Center"
                  : portalType === "SECURITY"
                    ? "Security Portal"
                    : portalType === "STUDENT"
                      ? "Student Portal"
                      : "Parent Portal"}
              {institutionCode ? ` • ${institutionCode}` : ""}
              {academicYearName ? ` • AY ${academicYearName}` : ""}
            </p>
          </div>
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--portal-sidebar-bg,#123B5A)] text-[var(--portal-sidebar-text,#FFFFFF)] ml-1">
            {(() => {
              if (portalType === "INSTITUTION_ADMIN") return "Institution Admin";
              if (portalType === "SUPER_ADMIN") return "Super Admin";
              if (portalType === "SECURITY") return "Security";
              return portalType === "STUDENT" ? "Active Student" : "Active Parent";
            })()}
          </span>
        </div>
      </div>

      {/* Right side: Academic Year, Notifications, User Profile */}
      <div className="flex items-center gap-2.5 sm:gap-3.5">
        {/* Portal Division Switching: Parent Child & Division Selector OR Student Enrollment Selector */}
        {portalType === "PARENT" ? (
          <ParentChildDivisionSwitcher
            selectedChildId={selectedChildId}
            onSelectChild={onSelectChild}
          />
        ) : portalType === "STUDENT" ? (
          <StudentDivisionSwitcher />
        ) : null}

        {/* Academic Year Switcher matching Admin Header */}
        {academicYearName ? (
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#1E293B]">
            <Calendar className="w-4 h-4 text-[var(--portal-accent,#F5A000)]" />
            <span>AY {academicYearName}</span>
          </div>
        ) : null}

        <NotificationDropdown showSchoolAlerts={isSchoolInstitution(institutionType)} />

        <div className="h-6 w-px bg-[#E2E8F0] hidden sm:block" />

        <div className="relative" ref={profileMenuRef}>
          <button
            type="button"
            onClick={() => setIsProfileMenuOpen((prev) => !prev)}
            className="sst-btn-glass flex items-center gap-2 rounded-full border border-slate-200/80 px-2.5 py-1.5 text-left transition-all hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer"
            aria-haspopup="menu"
            aria-expanded={isProfileMenuOpen}
            aria-label="User Profile Menu"
          >
            {portalType !== "STUDENT" && (
              <div className="w-8 h-8 rounded-full overflow-hidden bg-[var(--portal-sidebar-bg,#123B5A)] text-[var(--portal-sidebar-text,#FFFFFF)] flex items-center justify-center font-bold text-xs shadow-xs shrink-0">
                {effectiveAvatarUrl ? (
                  <img
                    src={effectiveAvatarUrl}
                    alt={userFullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  userFullName
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                    .substring(0, 2)
                    .toUpperCase()
                )}
              </div>
            )}
            <div className="hidden md:block text-left">
              <p className="text-xs font-semibold text-[var(--portal-primary-text,#1E293B)] leading-tight">
                {portalType === "STUDENT" ? (
                  <span className="text-[#0EA5E9] font-bold">{userFullName}</span>
                ) : (
                  <>Hi, <span className="text-[#0EA5E9] font-bold">{userFullName}</span></>
                )}
              </p>
              <p
                className="text-[11px] text-[var(--portal-secondary-text,#64748B)] truncate max-w-[160px]"
                title={userEmail || userRole.toLowerCase()}
              >
                {userEmail || userRole.toLowerCase()}
              </p>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
          </button>

          {isProfileMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-52 rounded-xl bg-[#27323F] text-slate-100 shadow-xl border border-slate-700/80 py-1.5 z-50 animate-in fade-in"
            >
              <div className="px-3.5 py-2 border-b border-slate-700/80 md:hidden">
                <p className="text-xs font-bold text-white truncate">Hi, {userFullName}</p>
                <p className="text-[11px] text-slate-400 truncate">{userEmail || userRole.toLowerCase()}</p>
              </div>
              <Link
                href={portalType === "PARENT" ? "/parent/dashboard" : "/student/profile"}
                role="menuitem"
                onClick={() => setIsProfileMenuOpen(false)}
                className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
              >
                <User className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>My Profile</span>
              </Link>
              {studentSettingsHref && (
                <Link
                  href={studentSettingsHref}
                  role="menuitem"
                  onClick={() => setIsProfileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
                >
                  <Settings className="w-3.5 h-3.5 text-[#14B8A6]" />
                  <span>Settings</span>
                </Link>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  setIsPasswordModalOpen(true);
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium bg-transparent text-slate-200 hover:bg-white/10 hover:text-white text-left transition-colors cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#F5A000]" />
                <span>Change Password</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  handleLogout();
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium bg-transparent text-slate-200 hover:bg-red-500/20 hover:text-red-200 text-left transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-300" />
                <span>Log Out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
    </header>
  );
};
