"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, Building2, CreditCard, GraduationCap, RefreshCw, RotateCcw, Users } from "lucide-react";
import { DashboardAnalytics } from "@/components/super-admin/dashboard-analytics";
import { SuperAdminKpiCard } from "@/components/super-admin/kpi-card";
import { SuperAdminDashboardSkeleton } from "@/components/super-admin/dashboard-skeletons";
import {
  fetchDashboardSummaryWithCache,
  persistDashboardFilters,
  setCachedDashboardSummary,
  type DashboardFilterParams,
} from "@/components/super-admin/dashboard-cache";
import {
  getDefaultPresetBounds,
  resolveDashboardDateRange,
  toUtcDateString,
  type DashboardPresetRange,
} from "@/lib/super-admin/date-range";
import type { DashboardSummary } from "@/lib/super-admin/dashboard";
import { startDashboardRefreshTimer } from "@/lib/super-admin/dashboard-refresh-timer";

const numberFormat = new Intl.NumberFormat("en-IN");

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

const PRESETS: Array<{ value: Exclude<DashboardPresetRange, "custom">; label: string }> = [
  { value: "7d", label: "7 Days" },
  { value: "30d", label: "30 Days" },
  { value: "90d", label: "90 Days" },
  { value: "12m", label: "12 Months" },
];

export function AdminDashboard({
  summary: initialSummary,
  initialLoadedAt = null,
  unavailable: initialUnavailable = false,
  initialError = null,
  filters: initialFilters = { from: "", to: "", range: "12m" },
}: {
  summary: DashboardSummary | null;
  initialLoadedAt?: string | null;
  unavailable?: boolean;
  initialError?: string | null;
  filters?: { from: string; to: string; range: string };
}) {
  const todayStr = useMemo(() => toUtcDateString(new Date()), []);
  const defaultBounds = useMemo(() => getDefaultPresetBounds("12m"), []);

  const [summary, setSummary] = useState<DashboardSummary | null>(initialSummary);
  const [unavailable, setUnavailable] = useState(initialUnavailable);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialLoadedAt);

  const [activeFilters, setActiveFilters] = useState<DashboardFilterParams>({
    range: initialFilters.range || "12m",
    from: initialFilters.from || defaultBounds.fromStr,
    to: initialFilters.to || defaultBounds.toStr,
  });

  const [draftFrom, setDraftFrom] = useState<string>(initialFilters.from || defaultBounds.fromStr);
  const [draftTo, setDraftTo] = useState<string>(initialFilters.to || defaultBounds.toStr);
  const requestIdRef = useRef(0);
  const requestInFlightRef = useRef(false);
  const refreshHandlerRef = useRef<() => void>(() => {});

  // Seed client cache from SSR payload on initial mount and restore persisted filters if returning
  useEffect(() => {
    if (initialSummary && !initialUnavailable) {
      setCachedDashboardSummary(
        {
          range: initialFilters.range || "12m",
          from: initialFilters.from || "",
          to: initialFilters.to || "",
        },
        initialSummary
      );
    }

    persistDashboardFilters({
      range: initialFilters.range || "12m",
      from: initialFilters.range === "custom" ? initialFilters.from : "",
      to: initialFilters.range === "custom" ? initialFilters.to : "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    refreshHandlerRef.current = refreshDashboard;
  });

  useEffect(() => startDashboardRefreshTimer(
    () => refreshHandlerRef.current(),
    () => document.visibilityState === "visible",
  ), []);

  function syncUrl(filters: DashboardFilterParams) {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (filters.range) params.set("range", filters.range);
    if (filters.range === "custom" || (filters.from && filters.to)) {
      if (filters.from) params.set("from", filters.from);
      if (filters.to) params.set("to", filters.to);
    }
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `/super-admin?${qs}` : "/super-admin");
  }

  async function loadFilters(
    queryFilters: DashboardFilterParams,
    options: { displayFrom: string; displayTo: string; forceRefresh?: boolean }
  ) {
    if (requestInFlightRef.current) return;
    requestInFlightRef.current = true;
    const reqId = ++requestIdRef.current;
    setIsRefreshing(true);
    setErrorMsg(null);
    setFilterError(null);

    try {
      const nextSummary = await fetchDashboardSummaryWithCache(queryFilters, {
        forceRefresh: options.forceRefresh ?? false,
      });
      if (reqId !== requestIdRef.current) return;
      setSummary(nextSummary);
      setLastUpdated(new Date().toISOString());
      setUnavailable(false);
      setActiveFilters({
        range: queryFilters.range,
        from: options.displayFrom,
        to: options.displayTo,
      });
      persistDashboardFilters(queryFilters);
      syncUrl(queryFilters);
    } catch (err: unknown) {
      if (reqId !== requestIdRef.current) return;
      const msg = err instanceof Error ? err.message : "Failed to load dashboard data.";
      setErrorMsg(msg);
      if (!summary) {
        setUnavailable(true);
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setIsRefreshing(false);
      }
      requestInFlightRef.current = false;
    }
  }

  function handlePresetClick(preset: Exclude<DashboardPresetRange, "custom">) {
    const bounds = getDefaultPresetBounds(preset);
    setDraftFrom(bounds.fromStr);
    setDraftTo(bounds.toStr);
    setFilterError(null);
    void loadFilters(
      { range: preset, from: "", to: "" },
      { displayFrom: bounds.fromStr, displayTo: bounds.toStr }
    );
  }

  function handleApplySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const resolved = resolveDashboardDateRange({
      range: "custom",
      from: draftFrom,
      to: draftTo,
    });
    if (!resolved.valid) {
      setFilterError(resolved.error);
      return;
    }
    setFilterError(null);
    void loadFilters(
      { range: "custom", from: resolved.fromStr, to: resolved.toStr },
      { displayFrom: resolved.fromStr, displayTo: resolved.toStr }
    );
  }

  function handleReset() {
    const bounds = getDefaultPresetBounds("12m");
    setDraftFrom(bounds.fromStr);
    setDraftTo(bounds.toStr);
    setFilterError(null);
    void loadFilters(
      { range: "12m", from: "", to: "" },
      { displayFrom: bounds.fromStr, displayTo: bounds.toStr, forceRefresh: true }
    );
  }

  function refreshDashboard() {
    if (requestInFlightRef.current) return;
    const queryFilters: DashboardFilterParams =
      activeFilters.range === "custom"
        ? { range: "custom", from: activeFilters.from, to: activeFilters.to }
        : { range: activeFilters.range || "12m", from: "", to: "" };
    void loadFilters(queryFilters, {
      displayFrom: activeFilters.from,
      displayTo: activeFilters.to,
      forceRefresh: true,
    });
  }

  if (isRefreshing && !summary) {
    return <SuperAdminDashboardSkeleton />;
  }

  if ((unavailable || !summary) && !isRefreshing) {
    return (
      <div className="sa-dashboard">
        <section className="sa-data-error" role="alert">
          <AlertTriangle size={20} />
          <div style={{ flex: 1 }}>
            <strong>Dashboard data is unavailable</strong>
            <p>{errorMsg || "Check the database connection and confirm that the approved Prisma migrations are available. No demo figures are shown."}</p>
          </div>
            <button type="button" className="sa-button sa-button-secondary" onClick={refreshDashboard}>
            <RefreshCw size={14} /> Retry
          </button>
        </section>
      </div>
    );
  }

  if (!summary) {
    return <SuperAdminDashboardSkeleton />;
  }

  const revenue = summary.monthlyRecurringRevenue
    ? formatMoney(summary.monthlyRecurringRevenue.amount, summary.monthlyRecurringRevenue.currency)
    : "Multiple currencies";

  const periodRevenueNote =
    summary.periodStats && summary.periodStats.revenueTotal !== null && summary.periodStats.revenueCurrency
      ? `${formatMoney(summary.periodStats.revenueTotal, summary.periodStats.revenueCurrency)} collected in period`
      : summary.monthlyRecurringRevenue
        ? "Estimated monthly recurring revenue"
        : "Multiple currencies are not combined";

  const stats = [
    {
      label: "Total Institutions",
      value: numberFormat.format(summary.totalInstitutions),
      note: `${numberFormat.format(summary.pendingInstitutions)} pending · ${numberFormat.format(summary.periodStats?.institutions ?? 0)} in period`,
      icon: Building2,
      tone: "blue" as const,
      href: "/super-admin/institutions",
    },
    {
      label: "Active Institutions",
      value: numberFormat.format(summary.activeInstitutions),
      note: `${numberFormat.format(summary.suspendedInstitutions)} suspended`,
      icon: Building2,
      tone: "green" as const,
      href: "/super-admin/institutions?status=ACTIVE",
    },
    {
      label: "Total Students",
      value: numberFormat.format(summary.totalStudents),
      note: `${numberFormat.format(summary.periodStats?.students ?? 0)} added in period`,
      icon: GraduationCap,
      tone: "violet" as const,
      href: "/super-admin/usage",
    },
    {
      label: "Platform Users",
      value: numberFormat.format(summary.totalUsers),
      note: `${numberFormat.format(summary.periodStats?.users ?? 0)} added in period`,
      icon: Users,
      tone: "orange" as const,
      href: "/super-admin/users",
    },
    {
      label: "Active Subscriptions",
      value: numberFormat.format(summary.activeSubscriptions),
      note: `${numberFormat.format(summary.expiredSubscriptions)} expired`,
      icon: CreditCard,
      tone: "teal" as const,
      href: "/subscriptions/institutions",
    },
    {
      label: "Platform Revenue",
      value: revenue,
      note: periodRevenueNote,
      icon: Activity,
      tone: "navy" as const,
      href: "/subscriptions/reports",
    },
  ];

  return (
    <div className="sa-dashboard">
      <section className="sa-welcome" aria-labelledby="welcome-title">
        <div>
          <p className="sa-eyebrow">PLATFORM OVERVIEW</p>
          <h2 id="welcome-title">Super Admin Dashboard</h2>
          <p>Sohan Soft Tech · Platform Overview &amp; Management</p>
          {lastUpdated && <p className="sa-last-updated">Last updated {new Date(lastUpdated).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>}
        </div>
        <div className="sa-welcome-actions">
          {isRefreshing && (
            <span className="sa-refreshing-pill" role="status" aria-live="polite">
              <span className="sa-loading-spinner" aria-hidden="true" /> Updating…
            </span>
          )}
          <button
            type="button"
            className="sa-button sa-button-secondary sa-refresh-button"
            onClick={refreshDashboard}
            disabled={isRefreshing}
            title="Refresh dashboard data"
          >
            <RefreshCw size={15} className={isRefreshing ? "sa-spinner" : ""} /> Refresh
          </button>
        </div>
      </section>

      <form className="sa-date-filter sa-analytics-filter" onSubmit={handleApplySubmit} noValidate>
        <div className="sa-date-filter-heading">
          <strong>Analytics period</strong>
          <span>
            Showing {activeFilters.from} to {activeFilters.to}
          </span>
        </div>

        <div className="sa-filter-presets" role="group" aria-label="Analytics period presets">
          {PRESETS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className={activeFilters.range === value ? "is-active" : ""}
              aria-pressed={activeFilters.range === value}
              disabled={isRefreshing}
              onClick={() => handlePresetClick(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="sa-date-inputs-group">
          <label className="sa-date-field">
            <span>From date</span>
            <input
              type="date"
              name="from"
              value={draftFrom}
              max={todayStr}
              onChange={(e) => {
                setDraftFrom(e.target.value);
                setFilterError(null);
              }}
              aria-label="From date"
            />
          </label>
          <label className="sa-date-field">
            <span>To date</span>
            <input
              type="date"
              name="to"
              value={draftTo}
              max={todayStr}
              min={draftFrom || undefined}
              onChange={(e) => {
                setDraftTo(e.target.value);
                setFilterError(null);
              }}
              aria-label="To date"
            />
          </label>
        </div>

        <div className="sa-filter-actions">
          <button type="submit" className="sa-button sa-button-primary" disabled={isRefreshing}>
            Apply
          </button>
          <button type="button" className="sa-button sa-button-secondary" onClick={handleReset} disabled={isRefreshing}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>

        {filterError && (
          <p className="sa-filter-error" role="alert">
            <AlertTriangle size={14} aria-hidden="true" /> {filterError}
          </p>
        )}
      </form>

      {errorMsg && (
        <section className="sa-data-error sa-dashboard-inline-error" role="alert">
          <AlertTriangle size={18} />
          <div style={{ flex: 1 }}>
            <strong>Unable to refresh analytics</strong>
            <p>{errorMsg}</p>
          </div>
          <button type="button" className="sa-button sa-button-secondary" onClick={refreshDashboard}>
            Retry
          </button>
        </section>
      )}

      <section className="sa-stats sa-dashboard-stats" aria-label="Live platform statistics">
        {stats.map((item) => (
          <SuperAdminKpiCard
            key={item.label}
            label={item.label}
            value={item.value}
            note={item.note}
            icon={item.icon}
            tone={item.tone}
            href={item.href}
            iconPosition="left"
          />
        ))}
      </section>

      <DashboardAnalytics summary={summary} isRefreshing={isRefreshing} />

      <section className="sa-dashboard-widgets" aria-label="Platform operations">
        <article className="sa-card sa-panel">
          <div className="sa-panel-heading">
            <div>
              <h3>Recent institution registrations</h3>
              <div className="sa-panel-subtitle">Institutions registered in the selected period</div>
            </div>
            <Link className="sa-small-link" href="/super-admin/institutions">
              View all
            </Link>
          </div>
          <div className="sa-widget-list">
            {summary.recentInstitutions.length === 0 ? (
              <p className="sa-chart-empty">No institution registrations in the selected period.</p>
            ) : (
              summary.recentInstitutions.map((institution) => (
                <Link className="sa-widget-row" href={`/super-admin/institutions/${institution.id}`} key={institution.id}>
                  <span className="sa-widget-icon">
                    <Building2 size={15} />
                  </span>
                  <span>
                    <strong>{institution.name}</strong>
                    <small>
                      {institution.type} · {institution.status}
                    </small>
                  </span>
                  <time>{new Date(institution.createdAt).toLocaleDateString("en-IN")}</time>
                </Link>
              ))
            )}
          </div>
        </article>
        <article className="sa-card sa-panel">
          <div className="sa-panel-heading">
            <div>
              <h3>Platform alerts</h3>
              <div className="sa-panel-subtitle">Items requiring administrator attention</div>
            </div>
            <AlertTriangle size={19} aria-hidden="true" />
          </div>
          <div className="sa-alert-list">
            <Link href="/subscriptions/payments" className="sa-alert-row">
              <AlertTriangle size={16} />
              <span>
                <strong>{summary.failedPayments} failed payments</strong>
                <small>{summary.periodStats?.failedPayments ?? 0} failed in selected period</small>
              </span>
            </Link>
            <Link href="/super-admin/support" className="sa-alert-row">
              <Activity size={16} />
              <span>
                <strong>{summary.openSupportTickets} open support tickets</strong>
                <small>Track unresolved requests</small>
              </span>
            </Link>
            <Link href="/subscriptions/renewals" className="sa-alert-row">
              <CreditCard size={16} />
              <span>
                <strong>{summary.expiringSubscriptions.length} subscriptions expiring soon</strong>
                <small>Next 30 days</small>
              </span>
            </Link>
          </div>
        </article>
      </section>
    </div>
  );
}
