"use client";

import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { MustChangePasswordBanner } from "@/components/shared/MustChangePasswordBanner";
import { StudentPreferencesApplier } from "@/components/student/StudentPreferencesApplier";
import { usePortalBranding } from "./PortalBrandingProvider";
import { DEFAULT_INSTITUTION_THEME, getContrastingTextColor } from "@/lib/theme-utils";
import { isPortalPathAllowedForInstitution } from "@/lib/institution-type-config";

interface PortalLayoutProps {
  children: React.ReactNode;
  portalType?: "STUDENT" | "PARENT" | "INSTITUTION_ADMIN" | "SUPER_ADMIN" | "SECURITY";
  pageTitle?: string;
  selectedChildId?: string;
  onSelectChild?: (childId: string) => void;
}

interface PortalShellProps {
  children: React.ReactNode;
  portalType?: PortalLayoutProps["portalType"];
}

interface PortalPageContextValue {
  registerPage: (pageTitle: string | undefined, selectedChildId: string | undefined) => void;
}

const PortalPageContext = React.createContext<PortalPageContextValue | null>(null);

export const PortalShell: React.FC<PortalShellProps> = ({
  children,
  portalType = "STUDENT",
}) => {
  const [pageTitle, setPageTitle] = useState<string | undefined>();
  const [selectedChildId, setSelectedChildId] = useState<string | undefined>();

  const registerPage = useCallback<PortalPageContextValue["registerPage"]>(
    (nextPageTitle, nextSelectedChildId) => {
      setPageTitle((current) => current === nextPageTitle ? current : nextPageTitle);
      setSelectedChildId((current) =>
        current === nextSelectedChildId ? current : nextSelectedChildId
      );
    },
    []
  );
  const pageContext = useMemo(() => ({ registerPage }), [registerPage]);

  return (
    <PortalPageContext.Provider value={pageContext}>
      <PortalLayoutFrame
        portalType={portalType}
        pageTitle={pageTitle}
        selectedChildId={selectedChildId}
      >
        {children}
      </PortalLayoutFrame>
    </PortalPageContext.Provider>
  );
};

export const PortalLayout: React.FC<PortalLayoutProps> = (props) => {
  const pageContext = useContext(PortalPageContext);

  useEffect(() => {
    if (pageContext) {
      pageContext.registerPage(props.pageTitle, props.selectedChildId);
    }
  }, [pageContext, props.pageTitle, props.selectedChildId]);

  if (pageContext) return <>{props.children}</>;
  return <PortalLayoutFrame {...props} />;
};

const PortalLayoutFrame: React.FC<PortalLayoutProps> = ({
  children,
  portalType = "STUDENT",
  pageTitle,
  selectedChildId,
  onSelectChild,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [internalChildId, setInternalChildId] = useState<string>("");
  const pathname = usePathname();
  const router = useRouter();
  const branding = usePortalBranding();
  const isPortalRouteAllowed = branding
    ? isPortalPathAllowedForInstitution(branding.institutionType, pathname)
    : true;
  const user = branding
    ? {
        fullName: branding.fullName,
        role: branding.role,
        institutionName: branding.institutionName,
        institutionType: branding.institutionType ?? null,
        institutionCode: branding.institutionCode,
        institutionLogo: branding.institutionLogo,
        email: branding.email,
        avatarUrl: branding.avatarUrl ?? null,
      }
    : null;

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("erp_active_child_id");
      if (stored) setInternalChildId(stored);
    }
    const handleChildChanged = (e: any) => {
      if (e.detail?.childId) {
        setInternalChildId(e.detail.childId);
      }
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  const effectiveRole = portalType === "INSTITUTION_ADMIN"
    ? "INSTITUTION_ADMIN"
    : portalType === "SUPER_ADMIN"
      ? "SUPER_ADMIN"
      : portalType === "SECURITY"
        ? "SECURITY"
        : user?.role === "PARENT" || (!user && portalType === "PARENT")
          ? "PARENT"
          : "STUDENT";

  useEffect(() => {
    if (!isPortalRouteAllowed) {
      router.replace(effectiveRole === "PARENT" ? "/parent/dashboard" : "/student/dashboard");
    }
  }, [effectiveRole, isPortalRouteAllowed, router]);
  const theme = branding?.themeConfig || DEFAULT_INSTITUTION_THEME;
  const portalThemeStyle = {
    "--portal-sidebar-bg": theme.sidebarBackground,
    "--portal-active-nav": theme.activeSidebarNav,
    "--portal-primary-button": theme.primaryButtonColor,
    "--portal-workspace-bg": theme.workspaceBackground,
    "--portal-card-bg": theme.cardBackground,
    "--portal-primary-text": theme.primaryTextColor,
    "--portal-secondary-text": theme.secondaryTextColor,
    "--portal-accent": theme.accentColor,
    "--portal-sidebar-text": getContrastingTextColor(theme.sidebarBackground),
    "--portal-active-nav-text": getContrastingTextColor(theme.activeSidebarNav),
    "--portal-accent-text": getContrastingTextColor(theme.accentColor),
    "--portal-primary-button-text": getContrastingTextColor(theme.primaryButtonColor),
  } as React.CSSProperties;
  const currentChildId = selectedChildId || internalChildId;
  const handleSelect = (id: string) => {
    setInternalChildId(id);
    if (typeof window !== "undefined") {
      localStorage.setItem("erp_active_child_id", id);
      document.cookie = `erp_active_child=${id}; path=/; max-age=86400`;
      window.dispatchEvent(new CustomEvent("activeChildChanged", { detail: { childId: id } }));
    }
    if (onSelectChild) onSelectChild(id);
  };

  return (
    <div
      className="sst-portal-theme flex min-h-screen lg:h-screen lg:overflow-hidden bg-[var(--portal-workspace-bg,#EEF1F5)]"
      style={portalThemeStyle}
    >
      {/* Shared Responsive Sidebar - Hidden in Print */}
      <div className="print:hidden">
        <Sidebar
          portalType={effectiveRole}
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          selectedChildId={currentChildId}
          userFullName={user?.fullName}
          userEmail={user?.email}
          userAvatarUrl={user?.avatarUrl}
          institutionName={user?.institutionName}
          institutionType={user?.institutionType}
          institutionLogo={user?.institutionLogo}
        />
      </div>

      {/* Main Content Area with Fixed Header and Independent Main Scrolling */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible">
        <div className="print:hidden">
          <Header
            portalType={portalType}
            userFullName={user?.fullName || "User"}
            userRole={effectiveRole}
            userEmail={user?.email}
            userAvatarUrl={user?.avatarUrl}
            institutionName={user?.institutionName || "Campus Portal"}
            institutionType={user?.institutionType}
            institutionCode={user?.institutionCode}
            institutionLogo={user?.institutionLogo}
            selectedChildId={currentChildId}
            onSelectChild={handleSelect}
            onMenuToggle={() => setSidebarOpen((prev) => !prev)}
          />

          <MustChangePasswordBanner />
          {effectiveRole === "STUDENT" && <StudentPreferencesApplier />}
        </div>

        <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 print:p-0 print:overflow-visible">
          <div className="max-w-7xl w-full mx-auto space-y-6 print:max-w-none print:space-y-4">
            {pageTitle && (
              <div className="print:hidden">
                <h1 className="text-xl sm:text-2xl font-bold text-[var(--portal-primary-text,#1E293B)]">
                  {pageTitle}
                </h1>
              </div>
            )}
            {isPortalRouteAllowed ? (
              children
            ) : (
              <div className="p-6 text-sm text-[#64748B]" role="status">
                This module is not available for your institution type. Redirecting...
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
