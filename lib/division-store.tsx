"use client";

/**
 * ============================================================================
 * Module: lib/division-store.tsx
 * Description: Lightweight React context that manages the active division
 *              selection for the admin portal UI.
 *
 * Design decisions:
 * - Intentionally separate from lib/store.tsx to avoid modifying the 7000-line
 *   store. This keeps division state isolated and testable.
 * - Division list is fetched from GET /api/admin/divisions (server-validated).
 * - Active division ID is persisted in the `sst_active_division` cookie so
 *   that resolveDivisionContext() on the server validates it on each API call.
 * - The cookie is set via document.cookie (HttpOnly is NOT used here because
 *   the client needs to write it; the server always re-validates its content).
 * ============================================================================
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { DivisionOption } from "@/components/layout/DivisionSwitcher";

export const ALL_DIVISIONS_ID = "__ALL__";

// ---------------------------------------------------------------------------
// Cookie constants (cleared automatically to prevent stale client overrides)
// ---------------------------------------------------------------------------

const COOKIE_NAME = "sst_active_division";

// ---------------------------------------------------------------------------
// Context shape
// ---------------------------------------------------------------------------

export interface DivisionContextValue {
  /** All ACTIVE divisions the user is authorized to access */
  divisions: DivisionOption[];
  /** Whether the user has institution-wide admin access */
  isInstitutionWideAdmin: boolean;
  /** Currently selected division ID, or ALL_DIVISIONS_ID ("__ALL__") */
  activeDivisionId: string | undefined;
  /** The active DivisionOption object (undefined when ALL or none selected) */
  activeDivision: DivisionOption | undefined;
  /** Whether the division list is being fetched */
  isDivisionsLoading: boolean;
  /** Error message if the fetch failed */
  divisionsError: string | null;
  /** Set the active division by ID (also updates the cookie) */
  setActiveDivision: (id: string) => void;
  /** Re-fetch the division list from the server */
  refreshDivisions: () => void;
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const DivisionContext = createContext<DivisionContextValue | undefined>(undefined);

export function useDivision(): DivisionContextValue {
  const ctx = useContext(DivisionContext);
  if (!ctx) {
    throw new Error("useDivision must be used inside <DivisionProvider>");
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function DivisionProvider({ children }: { children: React.ReactNode }) {
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [isInstitutionWideAdmin, setIsInstitutionWideAdmin] = useState(false);
  const [activeDivisionId, setActiveDivisionId] = useState<string | undefined>(undefined);
  const [isDivisionsLoading, setIsDivisionsLoading] = useState(true);
  const [divisionsError, setDivisionsError] = useState<string | null>(null);

  const fetchDivisions = useCallback(async () => {
    setIsDivisionsLoading(true);
    setDivisionsError(null);
    try {
      const res = await fetch("/api/admin/divisions", {
        credentials: "include",
        headers: { "Cache-Control": "no-store" },
      });
      if (!res.ok) {
        // Not authenticated, unpermitted, or subscription-restricted — leave global switcher empty
        if (res.status === 401 || res.status === 402 || res.status === 403) {
          setDivisions([]);
          return;
        }
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error || `Failed to load divisions (${res.status})`);
      }
      const json = await res.json();
      const list: DivisionOption[] = (json.data || []).filter(
        (d: DivisionOption) => d.status === "ACTIVE"
      );
      const wideAdmin: boolean = json.isInstitutionWideAdmin === true;
      setDivisions(list);
      setIsInstitutionWideAdmin(wideAdmin);

      // Authoritative resolution driven strictly by Super Admin configuration.
      // Any stale browser cookie override is cleared so refreshes and logins reflect DB state.
      const authoritativeDiv =
        (typeof json.authoritativeDivisionId === "string"
          ? list.find((d) => d.id === json.authoritativeDivisionId)
          : undefined) ||
        list.find((d) => d.isDefault) ||
        list[0];

      if (typeof document !== "undefined") {
        document.cookie = `${COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
      }

      if (authoritativeDiv) {
        setActiveDivisionId(authoritativeDiv.id);
      } else {
        setActiveDivisionId(undefined);
      }
    } catch (err: any) {
      setDivisionsError(err.message || "Failed to load divisions.");
    } finally {
      setIsDivisionsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDivisions();
  }, [fetchDivisions]);

  const setActiveDivision = useCallback((_id: string) => {
    // Educational divisions are controlled centrally by Super Admin; ignore client switches.
    console.warn("[DivisionProvider] Educational Division selection is centrally controlled by Super Admin.");
  }, []);

  const activeDivision =
    activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
      ? divisions.find((d) => d.id === activeDivisionId)
      : undefined;

  return (
    <DivisionContext.Provider
      value={{
        divisions,
        isInstitutionWideAdmin,
        activeDivisionId,
        activeDivision,
        isDivisionsLoading,
        divisionsError,
        setActiveDivision,
        refreshDivisions: fetchDivisions,
      }}
    >
      {children}
    </DivisionContext.Provider>
  );
}
