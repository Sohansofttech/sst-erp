import Link from "next/link";
import {
  Activity,
  Building2,
  Database,
  GraduationCap,
  Layers3,
  Gauge,
  HardDrive,
} from "lucide-react";
import { SuperAdminKpiCard } from "@/components/super-admin/kpi-card";
import type { getSuperAdminUsageAnalytics } from "@/lib/super-admin/usage-analytics";

type UsageData = Awaited<ReturnType<typeof getSuperAdminUsageAnalytics>>;
type UsageFilters = {
  institutionId: string;
  academicYearId: string;
  from: string;
  to: string;
  search: string;
};

const numberFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const palette = ["#123B5A", "#2563eb", "#F5A000", "#0f766e", "#7c3aed", "#16a34a", "#dc2626"];

function formatNumber(value: number) {
  return numberFormat.format(value);
}

function formatStorage(mb: number | null) {
  if (mb === null || !Number.isFinite(mb)) return "N/A";
  if (mb >= 1024 * 1024) return `${(mb / (1024 * 1024)).toFixed(2)} TB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function UsageLineChart({
  items,
  empty,
  label,
}: {
  items: { label: string; value: number }[];
  empty: boolean;
  label: string;
}) {
  if (empty) {
    return <div className="sa-usage-empty">No {label.toLowerCase()} are available for this period.</div>;
  }
  const max = Math.max(1, ...items.map((item) => item.value));
  const points = items.map((item, index) => {
    const x = items.length < 2 ? 380 : 30 + (index * 700) / (items.length - 1);
    const y = 188 - (item.value / max) * 150;
    return { x, y };
  });
  return (
    <div className="sa-usage-line-wrap">
      <svg viewBox="0 0 760 220" role="img" aria-label={label} className="sa-usage-line">
        {[0, 1, 2, 3].map((line) => (
          <line key={line} x1="30" x2="730" y1={38 + line * 50} y2={38 + line * 50} className="sa-chart-grid-line" />
        ))}
        {points.length > 1 ? (
          <polyline
            points={points.map((point) => `${point.x},${point.y}`).join(" ")}
            fill="none"
            stroke="#2563eb"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <circle cx={points[0]?.x ?? 380} cy={points[0]?.y ?? 188} r="5" fill="#2563eb" />
        )}
        {points.map((point, index) => (
          <circle key={items[index].label} cx={point.x} cy={point.y} r="4" fill="#F5A000" />
        ))}
      </svg>
      <div className="sa-usage-chart-labels" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item, index) => (
          <span key={item.label}>
            {items.length <= 8 || index === 0 || index === items.length - 1 || index % 2 === 0 ? item.label : ""}
          </span>
        ))}
      </div>
      <div className="sa-usage-line-summary">
        {items.map((item) => (
          <span key={`${item.label}-${item.value}`}><i />{item.label}: <strong>{formatNumber(item.value)}</strong></span>
        ))}
      </div>
    </div>
  );
}

function UsageBars({
  items,
  empty,
  formatter = formatNumber,
  emptyMessage,
}: {
  items: { label: string; value: number }[];
  empty: boolean;
  formatter?: (value: number) => string;
  emptyMessage: string;
}) {
  if (empty || items.length === 0) return <div className="sa-usage-empty">{emptyMessage}</div>;
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <div className="sa-usage-bars">
      {items.map((item, index) => (
        <div className="sa-usage-bar-row" key={item.label} title={`${item.label}: ${formatter(item.value)}`}>
          <span>{item.label}</span>
          <div className="sa-usage-bar-track">
            <i style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: palette[index % palette.length] }} />
          </div>
          <strong>{formatter(item.value)}</strong>
        </div>
      ))}
    </div>
  );
}

function SubscriptionDonut({ items }: { items: UsageData["subscriptionDistribution"] }) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) return <div className="sa-usage-empty">No active subscriptions are recorded for this selection.</div>;
  const gradient = items.reduce<{ cursor: number; stops: string[] }>(
    (result, item, index) => {
      const end = result.cursor + (item.value / total) * 360;
      return {
        cursor: end,
        stops: [...result.stops, `${palette[index % palette.length]} ${result.cursor}deg ${end}deg`],
      };
    },
    { cursor: 0, stops: [] },
  ).stops;
  return (
    <div className="sa-usage-donut-layout">
      <div className="sa-usage-donut" style={{ background: `conic-gradient(${gradient.join(", ")})` }}>
        <div><strong>{formatNumber(total)}</strong><span>active</span></div>
      </div>
      <div className="sa-usage-donut-legend">
        {items.map((item, index) => (
          <div key={item.label}>
            <i style={{ background: palette[index % palette.length] }} />
            <span>{item.label}</span>
            <strong>{formatNumber(item.value)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function capacityStatus(row: UsageData["rows"][number]) {
  if (!row.activeSubscription) return "No active subscription";
  if (row.utilization === null) return "No student limit";
  if (row.utilization >= 100) return "At capacity";
  if (row.utilization >= 80) return "Approaching capacity";
  return "Within capacity";
}

function UsageFiltersForm({
  usage,
  filters,
}: {
  usage: UsageData;
  filters: UsageFilters;
}) {
  return (
    <form className="sa-usage-filters sa-card" action="/super-admin/usage">
      <label>
        Institution
        <select name="institutionId" defaultValue={filters.institutionId}>
          <option value="">All institutions</option>
          {usage.institutions.map((institution) => (
            <option value={institution.id} key={institution.id}>{institution.name}</option>
          ))}
        </select>
      </label>
      <label>
        Academic year
        <select
          name="academicYearId"
          defaultValue={usage.selectedAcademicYearId ?? ""}
          disabled={!filters.institutionId}
        >
          <option value="">All years</option>
          {usage.academicYears.map((year) => (
            <option value={year.id} key={year.id}>{year.name}{year.isCurrent ? " · Current" : ""}</option>
          ))}
        </select>
      </label>
      <label>
        Measurement from
        <input type="date" name="from" defaultValue={usage.dateRange.from} />
      </label>
      <label>
        Measurement to
        <input type="date" name="to" defaultValue={usage.dateRange.to} />
      </label>
      <label className="sa-usage-search">
        Search institution
        <input name="q" maxLength={100} defaultValue={filters.search} placeholder="Institution name" />
      </label>
      <button className="sa-button sa-button-primary" type="submit">Apply filters</button>
    </form>
  );
}

export function UsageAnalyticsDashboard({
  usage,
  filters,
  filterError,
}: {
  usage: UsageData;
  filters: UsageFilters;
  filterError: string | null;
}) {
  const buildHref = (updates: Record<string, string>) => {
    const params = new URLSearchParams();
    const values: Record<string, string> = {
      q: filters.search,
      institutionId: filters.institutionId,
      academicYearId: usage.selectedAcademicYearId ?? "",
      from: usage.dateRange.from,
      to: usage.dateRange.to,
      sort: usage.tableSort,
      direction: usage.tableDirection,
      page: String(usage.tablePage),
      ...updates,
    };
    for (const [key, value] of Object.entries(values)) {
      if (value) params.set(key, value);
    }
    return `/super-admin/usage?${params.toString()}`;
  };
  const sortLink = (sort: UsageData["tableSort"], label: string) => {
    const direction = usage.tableSort === sort && usage.tableDirection === "asc" ? "desc" : "asc";
    return (
      <Link href={buildHref({ sort, direction, page: "1" })} className="sa-usage-sort">
        {label}{usage.tableSort === sort ? (usage.tableDirection === "asc" ? " ↑" : " ↓") : ""}
      </Link>
    );
  };

  const kpis = [
    { label: "Total institutions", value: formatNumber(usage.totalInstitutions), note: "Active platform records", icon: Building2, tone: "navy" as const },
    { label: "Registered students", value: formatNumber(usage.totalStudents), note: usage.selectedAcademicYearId ? "Selected institution and academic year" : "Stored student records in scope", icon: GraduationCap, tone: "blue" as const },
    { label: "Active subscriptions", value: formatNumber(usage.activeSubscriptions), note: "Currently valid subscriptions", icon: Layers3, tone: "green" as const },
    { label: "Recorded usage events", value: formatNumber(usage.recordedUsageEvents), note: "Measurement records in selected dates", icon: Activity, tone: "violet" as const },
    ...(usage.storageTotalMb === null && usage.storageUnavailable === null ? [] : [{
      label: "Storage consumed",
      value: formatStorage(usage.storageTotalMb),
      note: usage.storageUnavailable
        ? "Storage measurement table unavailable"
        : `Current tracked values · ${usage.storageMeasuredInstitutions} institutions`,
      icon: HardDrive,
      tone: "teal" as const,
    }]),
    { label: "Near student capacity", value: formatNumber(usage.approachingCapacity), note: "At least 80% of a finite plan limit", icon: Gauge, tone: "orange" as const },
  ];

  return (
    <div className="sa-module-page sa-usage-dashboard">
      <div className="sa-page-intro">
        <div>
          <h2>Usage Analytics</h2>
          <p>Platform-wide student, subscription, capacity and recorded measurement insights.</p>
        </div>
      </div>

      {filterError && <p className="sa-data-error" role="alert">{filterError} Showing the default 12-month measurement range.</p>}
      {usage.storageUnavailable && (
        <p className="sa-usage-source-note" role="status">
          {usage.storageUnavailable === "missing-table"
            ? "Storage data is unavailable because the InstitutionStorageUsage table is missing from this database. Migration 20261126_saf005_storage exists and must be applied through the approved database deployment process to enable storage tracking."
            : "Storage data could not be loaded from the database. Storage values are shown as N/A; the other usage analytics remain available."}
        </p>
      )}

      <UsageFiltersForm usage={usage} filters={filters} />
      {!filters.institutionId && (
        <p className="sa-usage-filter-note">
          Academic years belong to individual institutions. Select an institution to filter its current student records by academic year.
        </p>
      )}

      <section className="sa-usage-kpis" aria-label="Usage analytics summary">
        {kpis.map((item) => <SuperAdminKpiCard key={item.label} {...item} iconPosition="left" />)}
      </section>

      <section className="sa-usage-chart-grid" aria-label="Usage visual analytics">
        <article className={`sa-card sa-usage-panel ${usage.hasStudentRegistrations ? "" : "sa-usage-panel-empty"}`}>
          <div className="sa-usage-panel-heading">
            <div><h3>Student registrations</h3><p>New student records created by month · last 12 months; year filter applies to current counts only</p></div>
            <GraduationCap size={18} aria-hidden="true" />
          </div>
          <UsageLineChart items={usage.studentTrend} empty={!usage.hasStudentRegistrations} label="Monthly student registrations" />
        </article>
        <article className={`sa-card sa-usage-panel ${usage.studentDistribution.length ? "" : "sa-usage-panel-empty"}`}>
          <div className="sa-usage-panel-heading">
            <div><h3>Students by institution</h3><p>Top institutions by current registered-student count</p></div>
            <Building2 size={18} aria-hidden="true" />
          </div>
          <UsageBars items={usage.studentDistribution} empty={usage.studentDistribution.length === 0} emptyMessage="No registered students are available for this selection." />
        </article>
        <article className={`sa-card sa-usage-panel ${usage.subscriptionDistribution.length ? "" : "sa-usage-panel-empty"}`}>
          <div className="sa-usage-panel-heading">
            <div><h3>Active subscription plans</h3><p>Current subscriptions grouped by configured plan</p></div>
            <Layers3 size={18} aria-hidden="true" />
          </div>
          <SubscriptionDonut items={usage.subscriptionDistribution} />
        </article>
        <article className={`sa-card sa-usage-panel ${usage.hasUsageMeasurements ? "" : "sa-usage-panel-empty"}`}>
          <div className="sa-usage-panel-heading">
            <div><h3>Recorded measurement trends</h3><p>Monthly usage metric records · selected date range</p></div>
            <Database size={18} aria-hidden="true" />
          </div>
          <UsageLineChart items={usage.usageTrend} empty={!usage.hasUsageMeasurements} label="Monthly usage measurement records" />
        </article>
        {usage.hasStorageMeasurements && (
          <article className="sa-card sa-usage-panel sa-usage-panel-wide">
            <div className="sa-usage-panel-heading">
              <div><h3>Current tracked storage by institution</h3><p>Current persisted storage usage; date filters apply to historical measurements only</p></div>
              <HardDrive size={18} aria-hidden="true" />
            </div>
            <UsageBars
              items={usage.storageDistribution}
              empty={false}
              formatter={(value) => formatStorage(value)}
              emptyMessage="No storage measurements are available."
            />
          </article>
        )}
      </section>

      <section className="sa-card sa-module-panel sa-usage-table-panel">
        <div className="sa-usage-table-heading">
          <div><h3>Institution student capacity</h3><p>Current student records and the currently active plan limits.</p></div>
          <span>{formatNumber(usage.tableTotal)} institutions</span>
        </div>
        {usage.rows.length === 0 ? (
          <div className="sa-usage-empty sa-usage-table-empty">
            {usage.institutions.length === 0 ? "No active institution records are available." : "No institutions match the selected search and filters."}
          </div>
        ) : (
          <>
            <div className="sa-table-wrap">
              <table className="sa-table sa-usage-table">
                <thead>
                  <tr>
                    <th>{sortLink("institution", "Institution")}</th>
                    <th>{sortLink("students", "Registered students")}</th>
                    <th>{sortLink("capacity", "Student capacity")}</th>
                    <th>{sortLink("utilization", "Capacity used")}</th>
                    <th>Active subscription</th>
                    <th>Storage quota</th>
                    <th>Storage consumed</th>
                    <th>Usage status</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.rows.map((row) => {
                    const status = capacityStatus(row);
                    return (
                      <tr key={row.id}>
                        <td><strong>{row.name}</strong></td>
                        <td>{formatNumber(row.registeredStudents)}</td>
                        <td>{row.activeSubscription ? (row.studentCapacity === null ? "Unlimited" : formatNumber(row.studentCapacity)) : "N/A"}</td>
                        <td>{row.utilization === null ? "N/A" : `${row.utilization.toFixed(1)}%`}</td>
                        <td>{row.activeSubscription ?? "N/A"}</td>
                        <td>{row.storageQuotaMb === null ? "N/A" : `${formatNumber(Number(row.storageQuotaMb))} MB`}</td>
                        <td>{formatStorage(row.storageConsumedMb)}</td>
                        <td><span className={`sa-usage-status ${status.toLowerCase().replaceAll(" ", "-")}`}>{status}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {usage.tablePages > 1 && (
              <div className="sa-pagination sa-usage-pagination">
                <span>Page {usage.tablePage} of {usage.tablePages}</span>
                <div>
                  {usage.tablePage > 1 && <Link className="sa-button sa-button-secondary" href={buildHref({ page: String(usage.tablePage - 1) })}>Previous</Link>}
                  {usage.tablePage < usage.tablePages && <Link className="sa-button sa-button-secondary" href={buildHref({ page: String(usage.tablePage + 1) })}>Next</Link>}
                </div>
              </div>
            )}
          </>
        )}
        <p className="sa-usage-source-note">
          Student counts include all retained student records for non-archived institutions. Capacity utilization is shown only when the current active plan has a finite student limit; “approaching capacity” means at least 80%.
        </p>
        {!usage.hasUsageMeasurements && (
          <p className="sa-usage-source-note">
            No usage measurement records exist for the selected date range and institution scope. Historical measurement trends are unavailable, not zero. Current storage, when tracked, is sourced separately from persisted storage-usage records; student and subscription statistics come from current records.
          </p>
        )}
      </section>
    </div>
  );
}
