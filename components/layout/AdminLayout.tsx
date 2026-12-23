"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { usePathname, useRouter } from "next/navigation";
import { InstitutionProvider, useInstitution } from "@/lib/store";
import { DivisionProvider } from "@/lib/division-store";
import {
  fetchClientSession,
  getClientSessionIdentityFromResponse,
} from "@/lib/auth/client-session";
import {
  DEFAULT_INSTITUTION_THEME,
  getContrastingTextColor,
} from "@/lib/theme-utils";
import { AdminHeader } from "./AdminHeader";
import { AdminSidebar } from "./AdminSidebar";
import { WardenPortalSidebar } from "./WardenPortalSidebar";
import { MustChangePasswordBanner } from "@/components/shared/MustChangePasswordBanner";
import type { VerifiedAdminPageAuth } from "@/lib/security/admin-page-guard";
import {
  canAccessAdminPage,
  getRoleLandingRoute,
  isAdminPortalRole,
  isDepartmentalRole,
} from "@/lib/security/rbac";
import { isAdminPathAllowed, isGatedAdminPath } from "@/lib/institution-type-config";
import { resolveAdminGateViewState } from "@/lib/admin/admin-layout-state";

const AdminRoleContext = React.createContext<string | undefined>(undefined);
const AdminPermissionsContext = React.createContext<string[]>([]);

export function useAdminRole(): string | undefined {
  return React.useContext(AdminRoleContext);
}

export function useAdminPermissions(): string[] {
  return React.useContext(AdminPermissionsContext);
}

const AdminLayoutInner: React.FC<{
  sidebarOpen: boolean;
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  userRole?: string;
  userPermissions?: string[];
  initialUser?: { fullName: string; email: string; role: string } | null;
  supportAccess?: VerifiedAdminPageAuth["supportAccess"];
  children: React.ReactNode;
}> = ({ sidebarOpen, setSidebarOpen, userRole, userPermissions, initialUser, supportAccess, children }) => {
  const {
    theme,
    institutionKind,
    isProfileLoading,
    profileStatus,
    profileError,
    refreshProfile,
  } = useInstitution();
  const activeTheme = theme || DEFAULT_INSTITUTION_THEME;
  const pathname = usePathname();
  const router = useRouter();
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const isHostelWarden = (userRole || "").trim().toUpperCase() === "HOSTEL_WARDEN";
  // Modules that do not apply to this institution type are blocked by URL as well as hidden in navigation.
  const gatedPath = isGatedAdminPath(pathname);
  const pathAllowed = isAdminPathAllowed(institutionKind, pathname);
  const gateViewState = resolveAdminGateViewState({
    gatedPath,
    isProfileLoading,
    profileStatus,
    profileError,
    institutionKind,
    pathAllowed,
  });

  useEffect(() => {
    if (gateViewState === "module_not_allowed") router.replace("/admin");
  }, [gateViewState, router]);

  useEffect(() => {
    const mainEl = mainScrollRef.current;
    if (mainEl && typeof mainEl.scrollTo === "function") {
      mainEl.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [pathname]);

  return (
    <div
      className="flex h-screen overflow-hidden transition-colors duration-200"
      style={
        {
          backgroundColor: activeTheme.workspaceBackground,
          color: activeTheme.primaryTextColor,
          "--admin-sidebar-bg": activeTheme.sidebarBackground,
          "--admin-primary-btn": activeTheme.primaryButtonColor,
          "--admin-active-nav": activeTheme.activeSidebarNav,
          "--admin-workspace-bg": activeTheme.workspaceBackground,
          "--admin-card-bg": activeTheme.cardBackground,
          "--admin-text-primary": activeTheme.primaryTextColor,
          "--admin-text-secondary": activeTheme.secondaryTextColor,
          "--admin-accent": activeTheme.accentColor,
          "--admin-sidebar-text": getContrastingTextColor(activeTheme.sidebarBackground),
          "--admin-active-nav-text": getContrastingTextColor(activeTheme.activeSidebarNav),
          "--admin-primary-btn-text": getContrastingTextColor(activeTheme.primaryButtonColor),
          "--admin-chart-1": activeTheme.chartPalette?.[0] || "#123B5A",
          "--admin-chart-2": activeTheme.chartPalette?.[1] || "#F5A000",
          "--admin-chart-3": activeTheme.chartPalette?.[2] || "#14B8A6",
          "--admin-chart-4": activeTheme.chartPalette?.[3] || "#3B82F6",
          "--admin-chart-5": activeTheme.chartPalette?.[4] || "#8B5CF6",
        } as React.CSSProperties
      }
    >
      {/* Responsive Fixed/Sticky Left Sidebar with Independent Scrolling */}
      <Suspense fallback={<aside className="w-64 bg-[#123B5A] shrink-0 h-screen hidden lg:block" />}>
        {isHostelWarden ? (
          <WardenPortalSidebar
            key="HOSTEL_WARDEN"
            isOpen={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            user={initialUser}
          />
        ) : (
          <AdminSidebar
            key={userRole || "institution-admin"}
            isOpen={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            userRole={userRole}
            userPermissions={userPermissions}
          />
        )}
      </Suspense>

      {/* Main Content Area with Fixed Header and Independent Main Scrolling */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <Suspense fallback={<header className="h-16 bg-white border-b border-[#E2E8F0] shrink-0" />}>
          <AdminHeader
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            userRole={userRole}
            initialUser={initialUser}
          />
        </Suspense>
        {supportAccess && (
          <div className="shrink-0 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
              <div>
                <strong>Super Admin Support Access</strong>
                <span className="ml-2">{supportAccess.institutionName}</span>
              </div>
              <form action="/api/super-admin/support-access/exit" method="post">
                <button type="submit" className="rounded-md border border-amber-400 bg-white px-3 py-1 font-semibold">
                Return to Super Admin
                </button>
              </form>
            </div>
          </div>
        )}
        <MustChangePasswordBanner />
        <main
          ref={mainScrollRef}
          className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8"
          style={{ backgroundColor: activeTheme.workspaceBackground }}
        >
          <div className="max-w-7xl w-full mx-auto">
            {gateViewState === "loading" ? (
              <div className="p-6 text-sm text-[#64748B] flex items-center gap-2" role="status">
                <div className="w-5 h-5 border-2 border-[#123B5A] border-t-transparent rounded-full animate-spin" />
                Loading institution settings...
              </div>
            ) : gateViewState === "auth_required" ? (
              <div className="p-6 text-sm text-[#DC2626]" role="alert">
                <p className="font-semibold mb-2">Authentication required</p>
                <p>{profileError || "Your session has expired. Please log in again to access this module."}</p>
              </div>
            ) : gateViewState === "forbidden" ? (
              <div className="p-6 text-sm text-[#DC2626]" role="alert">
                <p className="font-semibold mb-2">Access restricted</p>
                <p>{profileError || "You do not have permission to access institution settings for this module."}</p>
              </div>
            ) : gateViewState === "api_error" ? (
              <div className="p-6 text-sm text-[#DC2626] space-y-3" role="alert">
                <div>
                  <p className="font-semibold mb-1">Unable to load institution settings</p>
                  <p>{profileError || "An unexpected error occurred while loading institution settings."}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshProfile(true)}
                  className="sst-btn-glass rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-[#123B5A] hover:bg-slate-50 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : gateViewState === "missing_institution_type" ? (
              <div className="p-6 text-sm text-[#DC2626]" role="alert">
                <p className="font-semibold mb-2">Institution type not configured</p>
                <p>This institution does not have a type set in the database. Please contact your Super Admin to configure the institution type (College, School, or Academy) in the Super Admin dashboard.</p>
                <p className="mt-2 text-xs text-[#64748B]">Module access cannot be determined until the institution type is set.</p>
              </div>
            ) : gateViewState === "module_not_allowed" ? (
              <div className="p-6 text-sm text-[#64748B]" role="status">
                This module is not available for your institution type. Redirecting...
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export const AdminLayout: React.FC<{
  children: React.ReactNode;
  initialAuth?: VerifiedAdminPageAuth | null;
}> = ({ children, initialAuth }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userRole, setUserRole] = useState<string | undefined>(initialAuth?.role);
  const [userPermissions, setUserPermissions] = useState<string[]>(initialAuth?.permissions || []);
  const sessionIdentityRef = useRef<string | null>(initialAuth?.sessionIdentity ?? null);
  const hasObservedSessionRef = useRef(Boolean(initialAuth?.sessionIdentity));
  const [sessionVerified, setSessionVerified] = useState(() =>
    Boolean(initialAuth?.sessionIdentity || initialAuth)
  );
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const router = useRouter();
  const isLoginPage = pathname === "/admin/login";
  const initialSessionIdentity = initialAuth?.sessionIdentity;
  const hasInitialAuth = Boolean(initialAuth);
  // The server layout has already resolved the live database role and permissions.
  // Do not let a client session refresh replace that identity in the portal frame.
  const authenticatedRole = initialAuth?.role ?? userRole;
  const authenticatedPermissions = initialAuth?.permissions ?? userPermissions;
  const authenticatedInstitutionType = initialAuth?.institutionType;
  const isRouteAuthorized =
    !authenticatedRole ||
    (isAdminPortalRole(authenticatedRole) &&
      (!isDepartmentalRole(authenticatedRole) ||
        canAccessAdminPage(
          authenticatedRole,
          authenticatedPermissions,
          pathname,
          authenticatedInstitutionType
        )));

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (isLoginPage) {
      sessionIdentityRef.current = null;
      hasObservedSessionRef.current = false;
      return;
    }

    let cancelled = false;
    let requestGeneration = 0;

    const verifySession = async () => {
      const currentRequestGeneration = ++requestGeneration;
      try {
        const json = await fetchClientSession(undefined, sessionIdentityRef.current);
        if (cancelled || currentRequestGeneration !== requestGeneration) return;
        if (!json.success || !json.data?.session) {
          if (hasObservedSessionRef.current) {
            sessionIdentityRef.current = null;
            hasObservedSessionRef.current = false;
          }
          setSessionVerified(false);
          setUserRole(undefined);
          setUserPermissions([]);
          router.replace("/admin/login");
          return;
        }

        const session = json.data.session;
        const role = (initialAuth?.role || session.role || "").toUpperCase();
        const perms: string[] = initialAuth?.permissions || (Array.isArray(json.data.session.permissions)
          ? json.data.session.permissions
          : []);
        const nextSessionIdentity = getClientSessionIdentityFromResponse(json);
        if (!hasObservedSessionRef.current || nextSessionIdentity !== sessionIdentityRef.current) {
          sessionIdentityRef.current = nextSessionIdentity;
          hasObservedSessionRef.current = true;
        }
        if (!hasInitialAuth) {
          setUserRole(role);
          setUserPermissions((previous) =>
            previous.length === perms.length && previous.every((permission, index) => permission === perms[index])
              ? previous
              : perms
          );
        }

        if (role === "STUDENT" || role === "PARENT") {
          router.replace("/dashboard");
        } else if (role === "TEACHER") {
          const institutionRoute = json.data.session.institutionSlug || json.data.session.institutionCode || json.data.session.institutionId;
          router.replace(institutionRoute ? `/campus/${encodeURIComponent(institutionRoute)}/teacher` : "/login?role=teacher");
        } else if (role === "SUPER_ADMIN") {
          router.replace("/super-admin");
        } else if (!isAdminPortalRole(role)) {
          router.replace("/admin/login");
        } else {
          const instType = initialAuth?.institutionType ?? json.data.session.institution?.type;
          if (
            isDepartmentalRole(role) &&
            !canAccessAdminPage(role, perms, pathnameRef.current, instType)
          ) {
            router.replace(getRoleLandingRoute(role, instType));
          } else {
            setSessionVerified(true);
          }
        }
      } catch {
        if (cancelled || currentRequestGeneration !== requestGeneration) return;
        setSessionVerified(false);
        router.replace("/admin/login");
      }
    };

    const refreshVisibleSession = () => {
      if (document.visibilityState === "visible") {
        void verifySession();
      }
    };

    if (!initialSessionIdentity && !hasObservedSessionRef.current) {
      void verifySession();
    }
    const intervalId = window.setInterval(() => {
      void verifySession();
    }, 60_000);
    window.addEventListener("focus", refreshVisibleSession);
    document.addEventListener("visibilitychange", refreshVisibleSession);

    return () => {
      cancelled = true;
      requestGeneration += 1;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshVisibleSession);
      document.removeEventListener("visibilitychange", refreshVisibleSession);
    };
  }, [hasInitialAuth, initialAuth?.permissions, initialAuth?.role, initialSessionIdentity, isLoginPage, router]);

  useEffect(() => {
    if (
      isLoginPage ||
      !sessionVerified ||
      !isDepartmentalRole(authenticatedRole) ||
      canAccessAdminPage(
        authenticatedRole,
        authenticatedPermissions,
        pathname,
        authenticatedInstitutionType
      )
    ) {
      return;
    }

    router.replace(getRoleLandingRoute(authenticatedRole, authenticatedInstitutionType));
  }, [
    authenticatedInstitutionType,
    authenticatedPermissions,
    authenticatedRole,
    isLoginPage,
    pathname,
    router,
    sessionVerified,
  ]);

  if (isLoginPage) {
    return (
      <InstitutionProvider>
        <div className="min-h-screen bg-[#EEF1F5]">
          <Suspense fallback={<div className="p-6 text-sm text-[#64748B]">Loading...</div>}>
            {children}
          </Suspense>
        </div>
      </InstitutionProvider>
    );
  }

  if (!sessionVerified || !isRouteAuthorized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EEF1F5] text-sm text-[#64748B]">
        Verifying Institution Admin access…
      </div>
    );
  }

  return (
    <AdminRoleContext.Provider value={authenticatedRole}>
      <AdminPermissionsContext.Provider value={authenticatedPermissions}>
      <InstitutionProvider
        key={initialAuth?.sessionIdentity || "anonymous"}
        initialProfile={
          initialAuth?.branding || initialAuth?.institutionType
            ? {
                id: initialAuth.branding?.institutionId || "",
                name: initialAuth.branding?.displayName || initialAuth.institutionName || "Campus Portal",
                code: initialAuth.branding?.code || "",
                logoUrl: initialAuth.branding?.logoUrl || "",
                primaryColor: initialAuth.branding?.primaryColor,
                accentColor: initialAuth.branding?.secondaryColor,
                themeConfig: initialAuth.branding?.themeConfig,
                institutionType: initialAuth.institutionType,
              }
            : undefined
        }
        initialTheme={initialAuth?.branding?.themeConfig}
      >
        <DivisionProvider>
          <AdminLayoutInner
            sidebarOpen={sidebarOpen}
            setSidebarOpen={setSidebarOpen}
            userRole={authenticatedRole}
            userPermissions={authenticatedPermissions}
            initialUser={initialAuth ? { fullName: initialAuth.fullName, email: initialAuth.email, role: initialAuth.role } : null}
            supportAccess={initialAuth?.supportAccess}
          >
            {children}
          </AdminLayoutInner>
        </DivisionProvider>
      </InstitutionProvider>
      </AdminPermissionsContext.Provider>
    </AdminRoleContext.Provider>
  );
};
