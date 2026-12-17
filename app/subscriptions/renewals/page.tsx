import Link from "next/link";
import { getPortalOverview, getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";

export const instant = false;

export default async function SubscriptionRenewalsPage({ searchParams }: { searchParams: Promise<{ filter?: string | string[] }> }) {
  const scope = await getSubscriptionPortalScope();
  const data = await getPortalOverview(scope);
  const params = await searchParams;
  const upcomingOnly = params.filter === "upcoming";
  const sections: Array<[string, typeof data.upcomingRenewals]> = upcomingOnly
    ? [["Upcoming renewals", data.upcomingRenewals]]
    : [["Upcoming renewals", data.upcomingRenewals], ["Expiring subscriptions", data.expiringSubscriptions]];
  return <div className="sc-page"><div className="sc-page-heading"><div><div className="sc-eyebrow">Lifecycle operations</div><h2>Renewals & upgrades</h2><p>{upcomingOnly ? "Upcoming renewals within 30 days." : "Current subscriptions renewing or expiring within 30 days."}</p></div><div className="sc-toolbar-actions">{upcomingOnly && <Link className="sc-button" href="/subscriptions/renewals">Show all renewals</Link>}<Link className="sc-button sc-button-primary" href="/subscriptions/institutions">Manage subscriptions</Link></div></div>
    {data.errors.length > 0 && <p role="alert" className="sc-data-notice">{data.errors.join(" ")}</p>}
    <div className={upcomingOnly ? "sc-dashboard-grid" : "sc-two-column"}>{sections.map(([title, rows]) => <section className="sc-card" key={title}><h3>{title}</h3>{rows.length ? <ul className="sc-list">{rows.map((row, index) => <li className="sc-list-item" key={`${row.institution}-${index}`}><span className="sc-list-main"><strong>{row.institution}</strong><small>{row.plan} · {row.status}</small></span><span>{row.date}</span></li>)}</ul> : <p>No records in this period.</p>}</section>)}</div>
    {!upcomingOnly && <p className="sc-data-notice">Paid renewals must be completed through the institution checkout. Subscription changes and history are available in the institution register.</p>}
  </div>;
}
