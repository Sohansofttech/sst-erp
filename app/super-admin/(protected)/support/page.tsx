import Link from "next/link";
import Form from "next/form";
import { AlertCircle, CheckCircle2, Clock, Inbox, LifeBuoy, Search } from "lucide-react";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";
import { DashboardRefresh } from "@/components/super-admin/dashboard-refresh";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  getSupportDashboard, supportCategories, supportPriorities, supportPriorityLabel,
  supportStatuses, supportStatusLabel, ticketCategory, type SupportFilters,
  supportKpiHref,
} from "@/lib/super-admin/support";

export const instant = false;

type SearchParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export default async function SupportPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await connection();
  const correlationId = randomUUID();
  scheduleSuperAdminPageTiming(correlationId, "support", startSuperAdminTimer());
  await requireSuperAdmin();
  const params = await searchParams;
  const rawStatus = first(params.status);
  const rawPriority = first(params.priority);
  const rawCategory = first(params.category);
  const pageNumber = Number(first(params.page));
  const filters: SupportFilters = {
    search: (first(params.q) ?? "").trim().slice(0, 100),
    status: supportStatuses.find((status) => status === rawStatus),
    priority: rawPriority === "HIGH_PRIORITY"
      ? "HIGH_PRIORITY"
      : supportPriorities.find((priority) => priority === rawPriority),
    category: supportCategories.find((category) => category === rawCategory),
    page: Number.isSafeInteger(pageNumber) && pageNumber > 0 ? Math.min(pageNumber, 100000) : 1,
  };

  let data: Awaited<ReturnType<typeof getSupportDashboard>>;
  try {
    data = await getSupportDashboard(filters, correlationId);
  } catch (error) {
    console.error("[SuperAdmin:Support] Failed to load tickets:", error instanceof Error ? error.name : "Unknown error");
    return <div className="sa-module-page"><div className="sa-page-intro"><div><h2>Support Management</h2><p>Manage institution support requests.</p></div></div><div className="sa-card sa-module-panel sa-data-error" role="alert"><strong>Support tickets could not be loaded.</strong><p>Please try again.</p><DashboardRefresh retry /></div></div>;
  }

  const stats = [
    { key: "all", label: "Total Support Tickets", value: data.counts.all, icon: LifeBuoy, color: "navy" },
    { key: "open", label: "Open Tickets", value: data.counts.open, icon: Inbox, color: "blue" },
    { key: "in-progress", label: "In Progress", value: data.counts.inProgress, icon: Clock, color: "orange" },
    { key: "resolved", label: "Resolved", value: data.counts.resolved, icon: CheckCircle2, color: "green" },
    { key: "high-priority", label: "High Priority", value: data.counts.highPriority, icon: AlertCircle, color: "orange" },
  ];
  const hasFilters = Boolean(filters.search || filters.status || filters.priority || filters.category);
  const linkForPreset = (key: string) => supportKpiHref(filters, key);
  const isPresetActive = (key: string) => {
    if (key === "all") return !filters.status && !filters.priority;
    if (key === "high-priority") return filters.priority === "HIGH_PRIORITY";
    const status = key === "open" ? "OPEN" : key === "in-progress" ? "IN_PROGRESS" : "RESOLVED";
    return filters.status === status;
  };
  const linkForPage = (page: number) => {
    const query = new URLSearchParams();
    if (filters.search) query.set("q", filters.search);
    if (filters.status) query.set("status", filters.status);
    if (filters.priority) query.set("priority", filters.priority);
    if (filters.category) query.set("category", filters.category);
    query.set("page", String(page));
    return `/super-admin/support?${query.toString()}`;
  };
  const pages = Math.ceil(data.total / data.pageSize);

  return <div className="sa-module-page">
    <div className="sa-page-intro"><div><h2>Support Management</h2><p>Review and respond to support requests from institutions.</p></div></div>
    <div className="sa-stats sa-support-kpi-grid">
      {stats.map(({ key, label, value, icon: Icon, color }) => <Link
        className={`sa-stat-link ${isPresetActive(key) ? "sa-stat-link-active" : ""}`}
        href={linkForPreset(key)}
        aria-current={isPresetActive(key) ? "page" : undefined}
        key={key}
      >
        <div className="sa-card sa-stat">
          <div className="sa-stat-top"><span className="sa-stat-label">{label}</span><span className={`sa-stat-icon sa-stat-icon-${color}`}><Icon size={18} /></span></div>
          <div className="sa-stat-value">{value.toLocaleString("en-IN")}</div>
        </div>
      </Link>)}
    </div>
    <section className="sa-card sa-module-panel">
      <h3>Support Tickets</h3>
      <Form className="sa-search-form" action="/super-admin/support" prefetch={false} style={{ flexWrap: "wrap" }}>
        <label className="sa-search-box"><Search size={16} /><input name="q" defaultValue={filters.search} placeholder="Search ticket, institution or subject" aria-label="Search support tickets" /></label>
        <select className="sa-filter-select" name="status" defaultValue={filters.status ?? ""} aria-label="Filter by status"><option value="">All statuses</option>{supportStatuses.map((status) => <option key={status} value={status}>{supportStatusLabel(status)}</option>)}</select>
        <select className="sa-filter-select" name="priority" defaultValue={filters.priority ?? ""} aria-label="Filter by priority"><option value="">All priorities</option><option value="HIGH_PRIORITY">High or Critical</option>{supportPriorities.map((priority) => <option key={priority} value={priority}>{supportPriorityLabel(priority)}</option>)}</select>
        <select className="sa-filter-select" name="category" defaultValue={filters.category ?? ""} aria-label="Filter by category"><option value="">All categories</option>{supportCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select>
        <button className="sa-button sa-button-primary">Apply</button>
        {hasFilters && <Link className="sa-button sa-button-secondary" href="/super-admin/support">Clear</Link>}
      </Form>
      {data.tickets.length === 0 ? <div className="sa-empty-state"><Inbox size={24} /><strong>{hasFilters || data.total ? "No matching support tickets" : "No support tickets yet"}</strong><span>{hasFilters ? "Try changing the search or filters." : data.total ? "There are no tickets on this page." : "Support requests submitted by institutions will appear here."}</span>{filters.page > 1 && <Link className="sa-small-link" href={linkForPage(1)}>Return to first page</Link>}</div> :
        <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Ticket ID</th><th>Institution Name</th><th>Subject</th><th>Category</th><th>Priority</th><th>Status</th><th>Created Date</th><th>Assigned To</th><th>Actions</th></tr></thead><tbody>
          {data.tickets.map((ticket) => <tr key={ticket.id}><td><Link className="sa-table-link" href={`/super-admin/support/${ticket.id}`}>{ticket.ticketNumber}</Link></td><td>{ticket.institution.name}</td><td><Link className="sa-table-link sa-support-subject-link" href={`/super-admin/support/${ticket.id}`}><span className="sa-cell-truncate" title={ticket.subject}>{ticket.subject}</span></Link></td><td>{ticketCategory(ticket.description)}</td><td><span className={`sa-support-badge ${ticket.priority === "HIGH" || ticket.priority === "URGENT" ? "sa-support-badge-alert" : ""}`}>{supportPriorityLabel(ticket.priority)}</span></td><td><span className="sa-support-badge">{supportStatusLabel(ticket.status)}</span></td><td>{ticket.createdAt.toLocaleDateString("en-IN")}</td><td>{ticket.assignedTo?.name ?? "Unassigned"}</td><td><Link className="sa-small-link" href={`/super-admin/support/${ticket.id}`}>View Details</Link></td></tr>)}
        </tbody></table></div>}
      {data.total > data.pageSize && <div className="sa-pagination"><span>{data.total} tickets · page {filters.page} of {pages}</span><div>{filters.page > 1 && <Link className="sa-button sa-button-secondary" href={linkForPage(filters.page - 1)}>Previous</Link>}{filters.page < pages && <Link className="sa-button sa-button-secondary" href={linkForPage(filters.page + 1)}>Next</Link>}</div></div>}
    </section>
  </div>;
}
