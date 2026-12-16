import { SuperAdminKpiSkeleton } from "@/components/super-admin/kpi-card";

export function SuperAdminDashboardSkeleton() {
  return (
    <div className="sa-dashboard" role="status" aria-busy="true" aria-label="Loading Super Admin dashboard">
      <section className="sa-welcome">
        <div style={{ flex: 1 }}>
          <div className="sa-skeleton-line sa-skeleton-w-30" style={{ height: 11, marginBottom: 10 }} />
          <div className="sa-skeleton-line sa-skeleton-h-lg sa-skeleton-w-45" style={{ marginBottom: 8 }} />
          <div className="sa-skeleton-line sa-skeleton-w-60" />
        </div>
        <div className="sa-skeleton-box" style={{ width: 104, height: 38, borderRadius: 9999 }} />
      </section>

      <div className="sa-card sa-date-filter" aria-hidden="true">
        <div className="sa-skeleton-line sa-skeleton-w-30" style={{ height: 34 }} />
        <div className="sa-skeleton-line sa-skeleton-w-45" style={{ height: 34 }} />
      </div>

      <section className="sa-stats sa-dashboard-stats" aria-label="Loading KPI cards">
        {Array.from({ length: 6 }, (_, index) => (
          <SuperAdminKpiSkeleton key={index} iconPosition="left" />
        ))}
      </section>

      <div className="sa-advanced-analytics" aria-hidden="true">
        <section className="sa-analytics-row sa-analytics-growth">
          <article className="sa-card sa-panel sa-analytics-main">
            <div className="sa-skeleton-line sa-skeleton-w-45" style={{ height: 18, marginBottom: 10 }} />
            <div className="sa-skeleton-line sa-skeleton-w-60" style={{ marginBottom: 20 }} />
            <div className="sa-skeleton-box" style={{ width: "100%", height: 210, borderRadius: 10 }} />
          </article>
          <article className="sa-card sa-panel">
            <div className="sa-skeleton-line sa-skeleton-w-60" style={{ height: 18, marginBottom: 10 }} />
            <div className="sa-skeleton-line sa-skeleton-w-45" style={{ marginBottom: 24 }} />
            <div className="sa-skeleton-box" style={{ width: 154, height: 154, borderRadius: "50%", margin: "12px auto" }} />
          </article>
        </section>

        <section className="sa-analytics-row">
          <article className="sa-card sa-panel">
            <div className="sa-skeleton-line sa-skeleton-w-45" style={{ height: 18, marginBottom: 14 }} />
            <div className="sa-skeleton-box" style={{ width: "100%", height: 180, borderRadius: 10 }} />
          </article>
          <article className="sa-card sa-panel">
            <div className="sa-skeleton-line sa-skeleton-w-45" style={{ height: 18, marginBottom: 14 }} />
            <div className="sa-skeleton-box" style={{ width: "100%", height: 180, borderRadius: 10 }} />
          </article>
        </section>
      </div>
    </div>
  );
}

export function SuperAdminSectionSkeleton({ title = "Loading module…" }: { title?: string }) {
  return (
    <div className="sa-module-page" role="status" aria-busy="true" aria-label={title}>
      <div className="sa-page-intro">
        <div style={{ flex: 1 }}>
          <div className="sa-skeleton-line sa-skeleton-h-lg sa-skeleton-w-30" style={{ marginBottom: 10 }} />
          <div className="sa-skeleton-line sa-skeleton-w-60" />
        </div>
      </div>

      <section className="sa-card sa-module-panel" aria-hidden="true">
        <div className="sa-skeleton-line sa-skeleton-w-45" style={{ height: 16, marginBottom: 18 }} />
        <div style={{ display: "grid", gap: 12 }}>
          {Array.from({ length: 6 }, (_, index) => (
            <div
              key={index}
              style={{
                display: "grid",
                gridTemplateColumns: "1.4fr 1fr 0.8fr 0.8fr",
                gap: 12,
                paddingBlock: 10,
                borderBottom: "1px solid #f1f5f9",
              }}
            >
              <span className="sa-skeleton-line sa-skeleton-w-75" />
              <span className="sa-skeleton-line sa-skeleton-w-60" />
              <span className="sa-skeleton-line sa-skeleton-w-45" />
              <span className="sa-skeleton-line sa-skeleton-w-60" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
