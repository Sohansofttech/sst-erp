"use client";

import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BarChart3,
  ChevronDown,
  CreditCard,
  Home,
  KeyRound,
  LogOut,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { InstitutionLogo } from "@/components/shared/InstitutionLogo";
import { ChangePasswordModal } from "@/components/shared/ChangePasswordModal";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { useInstitution } from "@/lib/store";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { cn } from "@/lib/utils";

interface AccountantSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  userRole?: string;
  userPermissions?: string[];
}

const NAV_STATE_STORAGE_KEY = "sst_accountant_sidebar_groups";
const GROUP_PREFS_EVENT = "sst-accountant-sidebar-prefs-change";

interface SidebarGroupPrefs {
  finance?: boolean;
  reports?: boolean;
  financeToggledRoute?: string;
  reportsToggledRoute?: string;
}

const SERVER_GROUP_PREFS: SidebarGroupPrefs = {};
let cachedRawPrefs: string | null | undefined;
let cachedParsedPrefs: SidebarGroupPrefs = SERVER_GROUP_PREFS;

function readSessionGroupPrefs(): SidebarGroupPrefs {
  if (typeof window === "undefined") return SERVER_GROUP_PREFS;
  try {
    const raw = window.sessionStorage.getItem(NAV_STATE_STORAGE_KEY);
    if (raw === cachedRawPrefs) return cachedParsedPrefs;
    cachedRawPrefs = raw;
    if (!raw) {
      cachedParsedPrefs = SERVER_GROUP_PREFS;
      return cachedParsedPrefs;
    }
    const parsed = JSON.parse(raw) as SidebarGroupPrefs;
    if (parsed && typeof parsed === "object") {
      cachedParsedPrefs = parsed;
      return cachedParsedPrefs;
    }
  } catch {
    // Ignore storage errors
  }
  cachedParsedPrefs = SERVER_GROUP_PREFS;
  return cachedParsedPrefs;
}

function writeSessionGroupPrefs(next: SidebarGroupPrefs) {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(next);
    window.sessionStorage.setItem(NAV_STATE_STORAGE_KEY, serialized);
    cachedRawPrefs = serialized;
    cachedParsedPrefs = next;
  } catch {
    cachedParsedPrefs = next;
  }
  window.dispatchEvent(new Event(GROUP_PREFS_EVENT));
}

function subscribeGroupPrefs(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(GROUP_PREFS_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(GROUP_PREFS_EVENT, handler);
  };
}

function getServerGroupPrefsSnapshot(): SidebarGroupPrefs {
  return SERVER_GROUP_PREFS;
}

export const AccountantSidebar: React.FC<AccountantSidebarProps> = ({
  isOpen,
  onClose,
  userRole,
  userPermissions = [],
}) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { profile, institutionKind } = useInstitution();

  const cleanPathname = (pathname || "/").replace(/\/+$/, "") || "/";
  const currentTab = (searchParams?.get("tab") || "").toLowerCase();
  const currentView = (searchParams?.get("view") || "").toLowerCase();
  const reportType = (searchParams?.get("type") || "").toLowerCase();

  const canFees = hasPermission(userPermissions, PERMISSIONS.FEES_READ, userRole);
  const canStudents = hasPermission(userPermissions, PERMISSIONS.STUDENTS_READ, userRole);
  const canFinanceReport = hasPermission(userPermissions, PERMISSIONS.REPORTS_FINANCE, userRole);
  const canExpenseRead = hasPermission(userPermissions, PERMISSIONS.EXPENSE_READ, userRole);
  const canExpenseReport = hasPermission(userPermissions, PERMISSIONS.EXPENSE_REPORT, userRole);
  const canReportsGroup = canFinanceReport || canExpenseRead || canExpenseReport;

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  const isFeesRoute = cleanPathname === "/admin/fees";
  const isReportsRoute =
    cleanPathname === "/admin/reports" || cleanPathname.startsWith("/admin/reports/");

  const isOfflineCounterActive =
    isFeesRoute && currentTab === "collection" && currentView === "counter";
  const isDashboardActive =
    isFeesRoute && currentTab === "" && currentView !== "counter";
  const isOverviewActive = isFeesRoute && currentTab === "overview";
  const isFeeCollectionActive =
    isFeesRoute && currentTab === "collection" && currentView !== "counter";
  const isInvoicesActive = isFeesRoute && currentTab === "invoices";
  const isStructuresActive = isFeesRoute && currentTab === "structures";
  const isReceiptsActive = isFeesRoute && currentTab === "receipts";
  const isConcessionsActive = isFeesRoute && currentTab === "concessions";
  const isRefundsActive = isFeesRoute && currentTab === "refunds";

  const isDailyCollectionReportActive =
    isReportsRoute && canFinanceReport && reportType === "daily";
  const isFinanceReportActive =
    isReportsRoute &&
    canFinanceReport &&
    reportType !== "daily" &&
    reportType !== "expenses";
  const isExpenseReportActive =
    isReportsRoute &&
    canExpenseReport &&
    (reportType === "expenses" || (!canFinanceReport && reportType !== "finance" && reportType !== "daily"));
  const isExpensesActive =
    cleanPathname === "/admin/expenses" || cleanPathname.startsWith("/admin/expenses/");
  const isStudentsActive =
    cleanPathname === "/admin/students" ||
    (cleanPathname.startsWith("/admin/students/") &&
      !cleanPathname.startsWith("/admin/students/import"));

  const isFinanceGroupActive =
    isOverviewActive ||
    isStructuresActive ||
    isFeeCollectionActive ||
    isInvoicesActive ||
    isReceiptsActive ||
    isConcessionsActive ||
    isRefundsActive ||
    isFinanceReportActive;
  const isReportsGroupActive =
    isDailyCollectionReportActive || isExpenseReportActive || isExpensesActive;

  // Keep SSR and the first client hydration render identical via getServerGroupPrefsSnapshot,
  // then read persisted sessionStorage preferences safely after hydration.
  const routeSearch = searchParams?.toString() || "";
  const currentRouteKey = routeSearch ? `${cleanPathname}?${routeSearch}` : cleanPathname;
  const groupPrefs = useSyncExternalStore(
    subscribeGroupPrefs,
    readSessionGroupPrefs,
    getServerGroupPrefsSnapshot,
  );

  const financeManuallyClosedHere =
    groupPrefs.finance === false &&
    (!isFinanceGroupActive || groupPrefs.financeToggledRoute === currentRouteKey);
  const financeOpen = !financeManuallyClosedHere;

  const reportsManuallyClosedHere =
    groupPrefs.reports === false &&
    (!isReportsGroupActive || groupPrefs.reportsToggledRoute === currentRouteKey);
  const reportsOpen = isReportsGroupActive
    ? !reportsManuallyClosedHere
    : typeof groupPrefs.reports === "boolean"
      ? groupPrefs.reports
      : false;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const toggleFinance = () => {
    const current = readSessionGroupPrefs();
    writeSessionGroupPrefs({
      ...current,
      finance: !financeOpen,
      financeToggledRoute: currentRouteKey,
    });
  };

  const toggleReports = () => {
    const current = readSessionGroupPrefs();
    writeSessionGroupPrefs({
      ...current,
      reports: !reportsOpen,
      reportsToggledRoute: currentRouteKey,
    });
  };

  const ensureGroupOpenOnChildClick = (group: "finance" | "reports") => {
    const current = readSessionGroupPrefs();
    writeSessionGroupPrefs({
      ...current,
      [group]: true,
      ...(group === "finance"
        ? { financeToggledRoute: undefined }
        : { reportsToggledRoute: undefined }),
    });
    onClose();
  };

  const institutionInitials = useMemo(() => {
    const trimmed = (profile?.name || "").trim();
    if (!trimmed) return "ERP";
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].substring(0, 3).toUpperCase();
    const stopWords = new Set(["OF", "AND", "&", "THE", "FOR", "IN", "AT"]);
    const meaningful = parts.filter((p) => !stopWords.has(p.toUpperCase()));
    const target = meaningful.length >= 2 ? meaningful : parts;
    return target.slice(0, 3).map((p) => p[0]).join("").toUpperCase();
  }, [profile?.name]);

  const erpSubtitle =
    institutionKind === "SCHOOL"
      ? "School ERP"
      : institutionKind === "ACADEMY"
        ? "Academy ERP"
        : institutionKind === "COLLEGE"
          ? "College ERP"
          : "School ERP";

  const financeSubItems = [
    { href: "/admin/fees?tab=overview", label: "Overview", active: isOverviewActive, visible: true },
    { href: "/admin/fees?tab=structures", label: "Fee Structures", active: isStructuresActive, visible: true },
    { href: "/admin/fees?tab=collection", label: "Fee Collection", active: isFeeCollectionActive, visible: true },
    { href: "/admin/fees?tab=invoices", label: "Invoices", active: isInvoicesActive, visible: true },
    { href: "/admin/fees?tab=receipts", label: "Payments & Receipts", active: isReceiptsActive, visible: true },
    { href: "/admin/fees?tab=concessions", label: "Concessions", active: isConcessionsActive, visible: true },
    { href: "/admin/fees?tab=refunds", label: "Refunds", active: isRefundsActive, visible: true },
    { href: "/admin/reports?type=finance", label: "Financial Reports", active: isFinanceReportActive, visible: canFinanceReport },
  ].filter((item) => item.visible);

  const reportSubItems = [
    { href: "/admin/reports?type=daily", label: "Daily Collection", active: isDailyCollectionReportActive, visible: canFinanceReport },
    { href: "/admin/expenses", label: "Expense Ledger", active: isExpensesActive, visible: canExpenseRead },
    { href: "/admin/reports?type=expenses", label: "Expense Reports", active: isExpenseReportActive, visible: canExpenseReport },
  ].filter((item) => item.visible);

  const handleSignOut = async () => {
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
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Accountant Portal Navigation"
        className={cn(
          "fixed top-0 bottom-0 left-0 z-50 w-64 bg-[#0D223D] text-white flex flex-col transition-transform duration-300 ease-in-out shadow-xl",
          "lg:static lg:h-full lg:shrink-0 lg:translate-x-0",
          isOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between gap-2 min-h-16 px-4 py-3 border-b border-white/10 shrink-0">
          <Link
            href="/admin/fees"
            onClick={onClose}
            className="flex items-center gap-3 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA] rounded-lg"
          >
            <div className="w-9 h-9 rounded-lg bg-white text-[#0D223D] flex items-center justify-center font-black text-xs shadow-xs shrink-0 overflow-hidden p-1">
              <InstitutionLogo
                logoUrl={profile?.logoUrl}
                institutionName={profile?.name || "Institution"}
                className="w-full h-full object-contain"
                fallback={institutionInitials}
              />
            </div>
            <div className="min-w-0">
              <span
                className="text-[13px] font-bold text-white block leading-snug line-clamp-2"
                title={profile?.name || "Campus Portal"}
              >
                {profile?.name || "Campus Portal"}
              </span>
              <span className="text-[10.5px] font-medium text-[#93A8C4] block truncate mt-0.5">
                {profile?.code ? `${profile.code} • ${erpSubtitle}` : erpSubtitle}
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#60A5FA] block mt-0.5">
                Accountant
              </span>
            </div>
          </Link>

          <button data-icon-only="true"
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="sst-sidebar-nav flex-1 overflow-y-auto px-3 py-4 space-y-1.5" aria-label="Primary">
          {canFees && (
            <Link
              href="/admin/fees"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]",
                isDashboardActive
                  ? "bg-[#166FE5] text-white font-semibold shadow-xs"
                  : "text-[#E2E8F0] hover:bg-white/10 hover:text-white",
              )}
            >
              <Home className="w-4 h-4 shrink-0 text-white" />
              <span>Dashboard</span>
            </Link>
          )}

          {canFees && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={toggleFinance}
                aria-expanded={financeOpen}
                aria-controls="accountant-finance-submenu"
                className={cn(
                  "w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]",
                  isFinanceGroupActive
                    ? "bg-[#1B3A63] text-white font-semibold"
                    : "text-[#E2E8F0] hover:bg-white/10 hover:text-white",
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <CreditCard className="w-4 h-4 shrink-0 text-white" />
                  <span className="truncate">Finance &amp; Accounts</span>
                </span>
                <ChevronDown
                  className={cn(
                    "w-4 h-4 shrink-0 text-white/80 transition-transform duration-200",
                    financeOpen && "rotate-180",
                  )}
                />
              </button>

              <div
                id="accountant-finance-submenu"
                aria-hidden={!financeOpen}
                className={cn(
                  "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                  financeOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                )}
              >
                <div className="overflow-hidden">
                  <div className="ml-5 pl-3 border-l border-white/15 space-y-0.5 py-0.5">
                    {financeSubItems.map((sub) => (
                      <Link
                        key={sub.href}
                        href={sub.href}
                        onClick={() => ensureGroupOpenOnChildClick("finance")}
                        tabIndex={financeOpen ? 0 : -1}
                        className={cn(
                          "block px-3 py-2 rounded-lg text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]",
                          sub.active
                            ? "bg-[#166FE5] text-white font-semibold shadow-xs"
                            : "text-[#CBD5E1] hover:bg-white/10 hover:text-white",
                        )}
                      >
                        {sub.label}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {canStudents && (
            <Link
              href="/admin/students"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]",
                isStudentsActive
                  ? "bg-[#166FE5] text-white font-semibold shadow-xs"
                  : "text-[#E2E8F0] hover:bg-white/10 hover:text-white",
              )}
            >
              <Users className="w-4 h-4 shrink-0 text-white" />
              <span>Student Directory</span>
            </Link>
          )}

          {canFees && (
            <Link
              href="/admin/fees?tab=collection&view=counter"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]",
                isOfflineCounterActive
                  ? "bg-[#166FE5] text-white font-semibold shadow-xs"
                  : "text-[#E2E8F0] hover:bg-white/10 hover:text-white",
              )}
            >
              <Receipt className="w-4 h-4 shrink-0 text-white" />
              <span>Offline Fee Counter</span>
            </Link>
          )}

          {canReportsGroup && reportSubItems.length > 0 && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={toggleReports}
                aria-expanded={reportsOpen}
                aria-controls="accountant-reports-submenu"
                className={cn(
                  "w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]",
                  isReportsGroupActive
                    ? "bg-[#1B3A63] text-white font-semibold"
                    : "text-[#E2E8F0] hover:bg-white/10 hover:text-white",
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <BarChart3 className="w-4 h-4 shrink-0 text-white" />
                  <span className="truncate">Reports</span>
                </span>
                <ChevronDown
                  className={cn(
                    "w-4 h-4 shrink-0 text-white/80 transition-transform duration-200",
                    reportsOpen && "rotate-180",
                  )}
                />
              </button>

              <div
                id="accountant-reports-submenu"
                aria-hidden={!reportsOpen}
                className={cn(
                  "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                  reportsOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                )}
              >
                <div className="overflow-hidden">
                  <div className="ml-5 pl-3 border-l border-white/15 space-y-0.5 py-0.5">
                    {reportSubItems.map((sub) => (
                      <Link
                        key={sub.href}
                        href={sub.href}
                        onClick={() => ensureGroupOpenOnChildClick("reports")}
                        tabIndex={reportsOpen ? 0 : -1}
                        className={cn(
                          "block px-3 py-2 rounded-lg text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]",
                          sub.active
                            ? "bg-[#166FE5] text-white font-semibold shadow-xs"
                            : "text-[#CBD5E1] hover:bg-white/10 hover:text-white",
                        )}
                      >
                        {sub.label}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isSettingsOpen}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary-btn,#F5A000)]",
              isSettingsOpen
                ? "bg-[var(--admin-active-nav,#F5A000)] text-[var(--admin-active-nav-text,#FFFFFF)] font-semibold shadow-xs"
                : "text-[#E2E8F0] hover:bg-white/10 hover:text-white",
            )}
          >
            <Settings className="w-4 h-4 shrink-0 text-current" />
            <span>Settings</span>
          </button>
        </nav>
      </aside>

      <Modal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="Account & Security Settings"
        institutionTheme
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-[var(--admin-text-primary,#123B5A)]">
              <ShieldCheck className="w-4 h-4 text-[var(--admin-primary-btn,#F5A000)]" />
              <span>Accountant Portal Access</span>
            </div>
            <p className="text-[#475569]">
              Institution: <strong className="text-[#1E293B]">{profile?.name || "Campus Portal"}</strong>
              {profile?.code ? ` (${profile.code})` : ""}
            </p>
            <p className="text-[#64748B]">
              Institution-wide settings and role governance are restricted to Institution Administrators.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="focus-visible:!ring-[var(--admin-primary-btn,#F5A000)] hover:!border-[var(--admin-primary-btn,#F5A000)]"
              onClick={() => {
                setIsSettingsOpen(false);
                setIsPasswordModalOpen(true);
              }}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Security &amp; Password
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSignOut()}
              className="text-[#DC2626] border-red-200 hover:bg-red-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </Button>
          </div>
        </div>
      </Modal>

      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        institutionTheme
      />
    </>
  );
};
