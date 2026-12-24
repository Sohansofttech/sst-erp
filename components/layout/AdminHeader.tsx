"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useInstitution } from "@/lib/store";
import { fetchClientSession } from "@/lib/auth/client-session";
import {
  Menu,
  Calendar,
  Building2,
  ChevronDown,
  User,
  ShieldCheck,
  LogOut,
  Sparkles,
  LayoutDashboard,
  KeyRound,
  Settings,
} from "lucide-react";
import { NotificationDropdown } from "@/components/shared/NotificationDropdown";
import { InstitutionLogo } from "@/components/shared/InstitutionLogo";
import { ChangePasswordModal } from "../shared/ChangePasswordModal";
import { getRoleLandingRoute, isFullAdminRole, ROLE_LABELS } from "@/lib/security/rbac";
import { DivisionSwitcher } from "@/components/layout/DivisionSwitcher";
import { useDivision } from "@/lib/division-store";
import { resolvePortalKindFromConfig } from "@/lib/institution-type-config";

interface AdminHeaderProps {
  onToggleSidebar: () => void;
  userRole?: string;
  initialUser?: { fullName: string; email: string; role: string } | null;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({ onToggleSidebar, userRole, initialUser }) => {
  const {
    profile,
    activeAcademicYear,
    academicYears,
    isAcademicYearsLoading,
    setActiveAcademicYear,
    institutionKind,
  } = useInstitution();
  const { activeDivision } = useDivision();
  const effectivePortalKind = resolvePortalKindFromConfig(
    institutionKind,
    activeDivision?.type
  );
  const [showYearMenu, setShowYearMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const yearMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  // Authenticated user identity derived from trusted server session
  const [fetchedUser, setFetchedUser] = useState<{
    fullName: string;
    email: string;
    role: string;
  } | null>(null);
  const [hasFinishedFetch, setHasFinishedFetch] = useState(Boolean(initialUser));
  const currentUser = initialUser || fetchedUser;
  const isLoadingUser = !initialUser && !hasFinishedFetch;

  useEffect(() => {
    if (initialUser) return;

    let isMounted = true;
    fetchClientSession()
      .then((data) => {
        if (isMounted && data?.success && data?.data?.session) {
          const sess = data.data.session;
          setFetchedUser({
            fullName: sess.fullName || "Authenticated User",
            email: sess.email || "",
            role: sess.role || "",
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setHasFinishedFetch(true);
      });
    return () => {
      isMounted = false;
    };
  }, [initialUser]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (yearMenuRef.current && !yearMenuRef.current.contains(event.target as Node)) {
        setShowYearMenu(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowYearMenu(false);
        setShowProfileMenu(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const resolvedRole = (currentUser?.role || userRole || "").toUpperCase();
  const portalHomeHref = resolvedRole ? getRoleLandingRoute(resolvedRole) : "/admin";
  const isInstitutionAdminRole =
    resolvedRole === "ADMIN" || resolvedRole === "INSTITUTION_ADMIN";
  const erpSubtitle =
    activeDivision?.type === "MONTESSORI"
      ? "Montessori School ERP"
      : activeDivision?.type === "HIGHER_SECONDARY"
        ? "Higher Secondary School ERP"
        : effectivePortalKind === "SCHOOL"
          ? "School ERP"
          : effectivePortalKind === "ACADEMY"
            ? "Academy ERP"
            : "College ERP";
  const hideAdminProfileOptions =
    resolvedRole === "ACCOUNTANT" || resolvedRole === "TRANSPORT_OFFICER";

  const displayedName = isLoadingUser
    ? "Loading..."
    : currentUser?.fullName || (isInstitutionAdminRole ? "Institution Admin" : "Administrator");

  const userInitials = useMemo(() => {
    if (!currentUser?.fullName) return "AD";
    const parts = currentUser.fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }, [currentUser]);

  const roleDisplay = useMemo(() => {
    if (!resolvedRole) {
      return isLoadingUser ? "Loading..." : "Authenticated User";
    }
    return ROLE_LABELS[resolvedRole] || "Authenticated User";
  }, [resolvedRole, isLoadingUser]);

  const handleLogout = async () => {
    try {
      if (typeof window !== "undefined") {
        localStorage.removeItem("erp_token");
        localStorage.removeItem("erp_user");
        localStorage.removeItem("erp_institution_name");
        localStorage.removeItem("sst_erp_inst_admin_profile");
      }
      await fetch("/api/auth/me", { method: "POST", credentials: "include" });
      window.location.href = "/login";
    } catch {
      window.location.href = "/login";
    }
  };

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between h-16 px-4 md:px-6 bg-white border-b border-[#E2E8F0] shadow-xs">
      {/* Left: Mobile Toggle & Institution Name */}
      <div className="flex items-center gap-3">
        <button data-icon-only="true"
          type="button"
          onClick={onToggleSidebar}
          className="lg:hidden p-2 rounded-lg text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
          aria-label="Toggle Navigation"
        >
          <Menu className="w-5 h-5" />
        </button>

        <Link href={portalHomeHref}>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--admin-sidebar-bg,#123B5A)] text-[var(--admin-sidebar-text,#FFFFFF)] font-bold shadow-xs overflow-hidden">
              <InstitutionLogo
                logoUrl={profile.logoUrl}
                institutionName={profile.name || "Institution"}
                className="w-full h-full rounded-lg object-contain p-1"
                fallback={<Building2 className="w-5 h-5" />}
              />
            </div>
            <div>
              <div className="flex items-center gap-1">
                <h1 className="text-sm md:text-base font-bold text-[#1E293B] leading-tight truncate max-w-[200px] sm:max-w-xs md:max-w-md">
                  {profile.name}
                </h1>
                <LayoutDashboard className="w-3 h-3 text-[#1E293B]" />
              </div>
              <p className="text-[11px] text-[#64748B] font-medium hidden sm:block">
                {profile.code ? `${profile.code} • ${erpSubtitle}` : erpSubtitle}
              </p>
            </div>
          </div>
        </Link>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Active Academic Year Switcher */}
        <div className="relative" ref={yearMenuRef}>
          <button
            type="button"
            onClick={() => {
              setShowYearMenu(!showYearMenu);
              setShowProfileMenu(false);
            }}
            aria-expanded={showYearMenu}
            aria-haspopup="menu"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-[#1E293B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            title="Switch Active Academic Year"
          >
            <Calendar className="w-4 h-4 text-[#F5A000]" />
            <div className="text-left hidden md:block">
              <span className="text-[10px] uppercase font-semibold text-[#64748B] block leading-none">
                Academic Year
              </span>
              <span className="text-xs font-bold text-[#123B5A] leading-none">
                {isAcademicYearsLoading ? "Loading..." : (activeAcademicYear?.name || "Not Set")}
              </span>
            </div>
            <span className="text-xs font-bold text-[#123B5A] md:hidden">
              {isAcademicYearsLoading ? "Loading..." : (activeAcademicYear?.name || "Not Set")}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" />
          </button>

          {showYearMenu && (
            <div role="menu" aria-label="Select Active Academic Year" className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-[#E2E8F0] p-1.5 z-40 animate-in fade-in zoom-in-95">
              <div className="px-3 py-2 text-[11px] font-bold text-[#64748B] uppercase tracking-wider border-b border-[#F1F5F9]">
                Select Active Year
              </div>
              <div className="py-1">
                {isAcademicYearsLoading ? (
                  <div className="px-3 py-3 text-xs text-[#64748B] text-center">
                    Loading academic years...
                  </div>
                ) : academicYears.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-[#64748B] text-center">
                    No academic years configured.
                  </div>
                ) : (
                  academicYears.map((ay) => (
                    <button
                      type="button"
                      role="menuitem"
                      data-button-style="preserve"
                      key={ay.id}
                      onClick={() => {
                        setActiveAcademicYear(ay.id);
                        setShowYearMenu(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg text-left transition-colors cursor-pointer ${
                        ay.isActive
                          ? "bg-[#FEF3C7] text-[#D97706] font-bold"
                          : "text-[#1E293B] hover:bg-[#F8FAFC]"
                      }`}
                    >
                      <span>{ay.name}</span>
                      {ay.isActive && (
                        <span className="text-[10px] font-semibold bg-[#F5A000] text-white px-1.5 py-0.5 rounded">
                          Active
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Multi-Division Switcher */}
        <DivisionSwitcher />

        {/* Live Notification Dropdown */}
        <NotificationDropdown showSchoolAlerts={effectivePortalKind === "SCHOOL"} />

        {/* User Profile */}
        <div className="relative" ref={profileMenuRef}>
          <button
            type="button"
            onClick={() => {
              setShowProfileMenu(!showProfileMenu);
              setShowYearMenu(false);
            }}
            aria-expanded={showProfileMenu}
            aria-haspopup="menu"
            className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-[#F1F5F9] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            aria-label="User Profile Menu"
          >
            <div className="w-8 h-8 rounded-full bg-[#123B5A] text-white flex items-center justify-center font-bold text-xs ring-2 ring-[#F5A000]/20">
              {isLoadingUser ? "..." : userInitials}
            </div>
            <div className="hidden lg:block text-left leading-none">
              <span className="text-xs font-bold text-[#1E293B] block">
                {displayedName}
              </span>
              <span className="text-[11px] text-[#F5A000] font-semibold">
                {roleDisplay}
              </span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[#64748B] hidden lg:block" />
          </button>

          {showProfileMenu && (
            <div role="menu" aria-label="User Account Actions" className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-[#E2E8F0] p-1.5 z-40 animate-in fade-in">
              <div className="px-3 py-2 border-b border-[#F1F5F9]">
                <p className="text-xs font-bold text-[#1E293B] truncate">
                  {displayedName}
                </p>
                <p className="text-[11px] text-[#64748B] truncate font-medium mt-0.5" title={currentUser?.email || undefined}>
                  {isLoadingUser ? "Loading..." : (currentUser?.email || "No email available")}
                </p>
                <div className="mt-1 flex items-center gap-1 text-[10px] text-[#14B8A6] font-bold">
                  <ShieldCheck className="w-3 h-3" />
                  {roleDisplay}
                </div>
              </div>
              <div className="p-1.5 space-y-1">
                {isFullAdminRole(resolvedRole) && !hideAdminProfileOptions && (
                  <>
                    <Link
                      role="menuitem"
                      href="/admin/settings?tab=profile"
                      onClick={() => setShowProfileMenu(false)}
                      className="sst-btn-glass flex w-full items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[#1E293B] transition-all"
                    >
                      <User className="w-3.5 h-3.5 text-[#64748B]" /> Institution Profile
                    </Link>
                    {!isInstitutionAdminRole && (
                      <Link
                        role="menuitem"
                        href="/admin/roles-permissions"
                        onClick={() => setShowProfileMenu(false)}
                        className="sst-btn-glass flex w-full items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[#1E293B] transition-all"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#F5A000]" /> Roles & Access
                      </Link>
                    )}
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowProfileMenu(false);
                    setIsPasswordModalOpen(true);
                  }}
                  className="sst-btn-glass flex w-full items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[#1E293B] text-left transition-all cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#F5A000]" /> Security & Password
                </button>
                {isInstitutionAdminRole && (
                  <Link
                    role="menuitem"
                    href="/admin/settings?tab=appearance"
                    onClick={() => setShowProfileMenu(false)}
                    className="sst-btn-glass flex w-full items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[#1E293B] transition-all"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#64748B]" /> Institution Settings
                  </Link>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowProfileMenu(false);
                    handleLogout();
                  }}
                  className="sst-btn-glass flex w-full items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[#DC2626] hover:bg-[#FEE2E2]/80 text-left transition-all cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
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
