import type { DashboardSummary } from "@/lib/super-admin/dashboard";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";

export type DashboardFilterParams = {
  range: string;
  from: string;
  to: string;
};

type CacheEntry = {
  summary: DashboardSummary;
  fetchedAt: number;
};

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 20;
const REQUEST_TIMEOUT_MS = 15_000;
const STORAGE_KEY = "sa_dashboard_filters_v1";
const ALLOWED_RANGES = new Set(["7d", "30d", "90d", "12m", "custom"]);

const summaryCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<DashboardSummary>>();
let cacheGeneration = 0;

export function buildDashboardCacheKey(filters: DashboardFilterParams): string {
  return JSON.stringify({
    range: filters.range || "12m",
    from: filters.from || "",
    to: filters.to || "",
  });
}

export function getCachedDashboardSummary(
  filters: DashboardFilterParams,
  now: number = Date.now()
): DashboardSummary | null {
  const key = buildDashboardCacheKey(filters);
  const entry = summaryCache.get(key);
  if (!entry) return null;
  if (now - entry.fetchedAt > CACHE_TTL_MS) {
    summaryCache.delete(key);
    return null;
  }
  return entry.summary;
}

export function setCachedDashboardSummary(
  filters: DashboardFilterParams,
  summary: DashboardSummary,
  now: number = Date.now()
): void {
  const key = buildDashboardCacheKey(filters);
  if (summaryCache.has(key)) {
    summaryCache.delete(key);
  }
  summaryCache.set(key, { summary, fetchedAt: now });
  while (summaryCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = summaryCache.keys().next().value;
    if (oldestKey === undefined) break;
    summaryCache.delete(oldestKey);
  }
}

export function invalidateSuperAdminDashboardCache(): void {
  cacheGeneration += 1;
  summaryCache.clear();
  inflightRequests.clear();
}

export function clearSuperAdminDashboardClientState(): void {
  invalidateSuperAdminDashboardCache();
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

export function buildDashboardHref(filters: DashboardFilterParams | null): string {
  if (!filters) return "/super-admin";

  const params = new URLSearchParams();
  const range = ALLOWED_RANGES.has(filters.range) ? filters.range : "12m";
  params.set("range", range);

  if (range === "custom") {
    const resolved = resolveDashboardDateRange({ range, from: filters.from, to: filters.to });
    if (!resolved.valid) {
      return "/super-admin";
    }
    params.set("from", filters.from);
    params.set("to", filters.to);
  }

  return `/super-admin?${params.toString()}`;
}

export function persistDashboardFilters(filters: DashboardFilterParams): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // Ignore storage unavailability
  }
}

export function readPersistedDashboardFilters(): DashboardFilterParams | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DashboardFilterParams>;
    if (!parsed || typeof parsed.range !== "string") return null;
    return {
      range: parsed.range,
      from: typeof parsed.from === "string" ? parsed.from : "",
      to: typeof parsed.to === "string" ? parsed.to : "",
    };
  } catch {
    return null;
  }
}

export async function fetchDashboardSummaryWithCache(
  filters: DashboardFilterParams,
  options?: {
    forceRefresh?: boolean;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<DashboardSummary> {
  const forceRefresh = options?.forceRefresh ?? false;
  const generation = cacheGeneration;
  if (!forceRefresh) {
    const cached = getCachedDashboardSummary(filters);
    if (cached) return cached;
  } else {
    summaryCache.delete(buildDashboardCacheKey(filters));
  }

  const key = buildDashboardCacheKey(filters);
  const existingInflight = inflightRequests.get(key);
  if (existingInflight && !forceRefresh) {
    return existingInflight;
  }

  const fetcher = options?.fetcher ?? fetch;
  const timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const params = new URLSearchParams();
  if (filters.range) params.set("range", filters.range);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);

  const executeFetch = async (): Promise<DashboardSummary> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(`/api/super-admin/dashboard?${params.toString()}`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        data?: DashboardSummary;
        error?: string;
      };

      if (!response.ok || !payload.success || !payload.data) {
        throw new Error(payload.error || `Request failed (${response.status})`);
      }

      if (generation === cacheGeneration) {
        setCachedDashboardSummary(filters, payload.data);
      }
      return payload.data;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error("Dashboard request timed out. Please retry.");
      }
      throw error instanceof Error ? error : new Error("Failed to load dashboard data.");
    } finally {
      clearTimeout(timer);
    }
  };

  const requestPromise = executeFetch().finally(() => {
    if (inflightRequests.get(key) === requestPromise) {
      inflightRequests.delete(key);
    }
  });

  inflightRequests.set(key, requestPromise);
  return requestPromise;
}
