"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CLIENT_BRANDING_UPDATED_EVENT,
  CLIENT_SESSION_INVALIDATED_EVENT,
  fetchClientSession,
  getInstitutionBrandingStorageKey,
  getClientSessionCacheGeneration,
  invalidateClientSessionResponseCache,
  isClientSessionCacheGenerationCurrent,
} from "@/lib/auth/client-session";
import {
  getPortalBrandingSnapshot,
  isPortalBrandingSnapshotForSession,
  type PortalBrandingSnapshot,
} from "@/lib/auth/portal-branding";

export {
  getPortalBrandingProviderKey,
  getPortalBrandingSnapshot,
  isPortalBrandingSnapshotForSession,
  type PortalBrandingSnapshot,
} from "@/lib/auth/portal-branding";

const PortalBrandingContext = createContext<PortalBrandingSnapshot | null>(null);

function sameBranding(
  left: PortalBrandingSnapshot | null,
  right: PortalBrandingSnapshot | null,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.institutionId === right.institutionId &&
    left.fullName === right.fullName &&
    left.email === right.email &&
    left.role === right.role &&
    left.institutionName === right.institutionName &&
    left.institutionCode === right.institutionCode &&
    left.institutionLogo === right.institutionLogo &&
    left.sessionIdentity === right.sessionIdentity &&
    JSON.stringify(left.themeConfig) === JSON.stringify(right.themeConfig)
  );
}

function cacheVerifiedInstitution(branding: PortalBrandingSnapshot): void {
  try {
    const previous = localStorage.getItem("erp_institution");
    if (previous) {
      const previousId = (JSON.parse(previous) as { id?: string }).id;
      if (previousId && previousId !== branding.institutionId) {
        localStorage.removeItem("erp_institution");
        localStorage.removeItem("erp_institution_name");
      }
    }

    localStorage.setItem("erp_institution_name", branding.institutionName);
    localStorage.setItem(
      "erp_institution",
      JSON.stringify({
        id: branding.institutionId,
        name: branding.institutionName,
        code: branding.institutionCode,
        logo: branding.institutionLogo,
      }),
    );
  } catch (error) {
    console.warn("Unable to cache verified institution branding.", error);
  }
}

function clearCachedPortalInstitution(): void {
  try {
    localStorage.removeItem("erp_institution");
    localStorage.removeItem("erp_institution_name");
  } catch (error) {
    console.warn("Unable to clear cached institution branding.", error);
  }
}

export function PortalBrandingProvider({
  initialBranding,
  sessionEndpoint = "/api/auth/me",
  children,
}: {
  initialBranding: PortalBrandingSnapshot | null;
  sessionEndpoint?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [branding, setBranding] = useState(initialBranding);
  const requestGeneration = useRef(0);
  const expectedSessionIdentity = useRef(initialBranding?.sessionIdentity ?? null);
  const expectedInstitutionId = useRef(initialBranding?.institutionId ?? null);

  useEffect(() => {
    let active = true;
    if (initialBranding) cacheVerifiedInstitution(initialBranding);

    const handleSessionInvalidated = () => {
      requestGeneration.current += 1;
      expectedSessionIdentity.current = null;
      expectedInstitutionId.current = null;
      clearCachedPortalInstitution();
      setBranding(null);
    };

    const refresh = async () => {
      const generation = ++requestGeneration.current;
      const cacheGeneration = getClientSessionCacheGeneration();
      const requestedSessionIdentity = expectedSessionIdentity.current;
      try {
        const response = await fetchClientSession(
          undefined,
          requestedSessionIdentity,
          sessionEndpoint,
        );
        if (
          !active ||
          generation !== requestGeneration.current ||
          !isClientSessionCacheGenerationCurrent(cacheGeneration)
        ) return;

        const nextBranding = getPortalBrandingSnapshot(response);
        if (!nextBranding) {
          clearCachedPortalInstitution();
          setBranding(null);
          router.refresh();
          return;
        }

        if (
          !isPortalBrandingSnapshotForSession(
            nextBranding,
            expectedSessionIdentity.current,
            expectedInstitutionId.current
          )
        ) {
          clearCachedPortalInstitution();
          setBranding(null);
          router.refresh();
          return;
        }

        if (!expectedSessionIdentity.current) {
          expectedSessionIdentity.current = nextBranding.sessionIdentity;
        }
        if (!expectedInstitutionId.current) {
          expectedInstitutionId.current = nextBranding.institutionId;
        }
        cacheVerifiedInstitution(nextBranding);
        setBranding((previous) =>
          sameBranding(previous, nextBranding) ? previous : nextBranding,
        );
      } catch (error) {
        if (active && generation === requestGeneration.current) {
          console.error("Unable to refresh the authenticated portal session.", error);
        }
      }
    };

    const handleBrandingUpdated = (event: Event) => {
      const updatedInstitutionId = (event as CustomEvent<{ institutionId?: string }>).detail?.institutionId;
      if (updatedInstitutionId && updatedInstitutionId === expectedInstitutionId.current) {
        invalidateClientSessionResponseCache();
        void refresh();
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (
        expectedInstitutionId.current &&
        event.key === getInstitutionBrandingStorageKey(expectedInstitutionId.current)
      ) {
        invalidateClientSessionResponseCache();
        void refresh();
      }
    };

    window.addEventListener(
      CLIENT_SESSION_INVALIDATED_EVENT,
      handleSessionInvalidated
    );
    window.addEventListener(CLIENT_BRANDING_UPDATED_EVENT, handleBrandingUpdated);
    window.addEventListener("storage", handleStorage);
    void refresh();
    const intervalId = window.setInterval(() => void refresh(), 60_000);
    const handleFocus = () => void refresh();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      requestGeneration.current += 1;
      window.clearInterval(intervalId);
      window.removeEventListener(
        CLIENT_SESSION_INVALIDATED_EVENT,
        handleSessionInvalidated
      );
      window.removeEventListener(CLIENT_BRANDING_UPDATED_EVENT, handleBrandingUpdated);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [initialBranding, router, sessionEndpoint]);

  const theme = branding?.themeConfig;
  const themeStyle = {
    "--portal-sidebar-bg": theme?.sidebarBackground ?? "#123B5A",
    "--portal-primary-btn": theme?.primaryButtonColor ?? "#F5A000",
    "--portal-active-nav": theme?.activeSidebarNav ?? "#F5A000",
    "--portal-workspace-bg": theme?.workspaceBackground ?? "#EEF1F5",
    "--portal-card-bg": theme?.cardBackground ?? "#FFFFFF",
    "--portal-text-primary": theme?.primaryTextColor ?? "#1E293B",
    "--portal-text-secondary": theme?.secondaryTextColor ?? "#64748B",
    "--portal-accent": theme?.accentColor ?? "#F5A000",
    "--portal-chart-1": theme?.chartPalette[0] ?? "#123B5A",
    "--portal-chart-2": theme?.chartPalette[1] ?? "#F5A000",
    "--portal-chart-3": theme?.chartPalette[2] ?? "#14B8A6",
    "--portal-chart-4": theme?.chartPalette[3] ?? "#3B82F6",
    "--portal-chart-5": theme?.chartPalette[4] ?? "#8B5CF6",
  } as React.CSSProperties;

  return (
    <PortalBrandingContext.Provider value={branding}>
      <div
        className="sst-institution-portal-theme"
        data-institution-id={branding?.institutionId}
        style={themeStyle}
      >
        {children}
      </div>
    </PortalBrandingContext.Provider>
  );
}

export function usePortalBranding(): PortalBrandingSnapshot | null {
  return useContext(PortalBrandingContext);
}
