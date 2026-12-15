"use client";

import { useMemo, useState } from "react";
import { CircleDollarSign, Download, RefreshCw } from "lucide-react";
import type { PortalRevenueReportData } from "@/lib/subscriptions/portal-data";

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString("en-IN")}`;
  }
}

function csvCell(value: string | number) {
  const raw = String(value).replace(/[\r\n]+/g, " ");
  const safe = typeof value === "string" && /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function SubscriptionRevenueReports({ report }: { report: PortalRevenueReportData }) {
  const currencies = useMemo(() => Array.from(new Set([
    ...report.verifiedRevenueByCurrency.map((item) => item.currency),
    ...report.monthlyRevenue.map((item) => item.currency),
  ])), [report.verifiedRevenueByCurrency, report.monthlyRevenue]);
  const [currency, setCurrency] = useState(currencies[0] ?? "");
  const selectedCurrency = currencies.includes(currency) ? currency : currencies[0] ?? "";
  const months = useMemo(() => {
    const start = new Date(`${report.from}T00:00:00.000Z`);
    const end = new Date(`${report.to}T00:00:00.000Z`);
    const result: Array<{ key: string; label: string; amount: number }> = [];
    const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    while (cursor <= last && result.length < 36) {
      const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
      const matching = report.monthlyRevenue.find((item) => item.month === key && item.currency === selectedCurrency);
      result.push({ key, label: cursor.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }), amount: matching?.amount ?? 0 });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return result;
  }, [report.from, report.to, report.monthlyRevenue, selectedCurrency]);
  const revenueText = !report.available
    ? "Unavailable"
    : report.verifiedRevenueByCurrency.length
      ? report.verifiedRevenueByCurrency.map((item) => money(item.amount, item.currency)).join(" · ")
      : "0";

  function downloadCsv() {
    const rows: Array<Array<string | number>> = [
      ["Report", "Revenue & Reports"], ["Date from", report.from], ["Date to", report.to], [],
      ["Successful payments by paid date", report.successfulPayments ?? "Unavailable"],
      ["Successful payments missing paid date", report.undatedSuccessfulPayments ?? "Unavailable"],
      ["Pending payments created in range", report.pendingPayments ?? "Unavailable"],
      ["Failed payments created in range", report.failedPayments ?? "Unavailable"], [],
      ["Verified revenue by currency"], ["Currency", "Collected amount"],
      ...report.verifiedRevenueByCurrency.map((item) => [item.currency, item.amount]), [],
      ["Payment status breakdown"], ["Status", "Count"], ...report.paymentStatuses.map((item) => [item.status, item.count]), [],
      ["Revenue by plan"], ["Plan", "Currency", "Collected amount", "Payments"],
      ...report.revenueByPlan.map((item) => [item.plan, item.currency, item.amount, item.payments]), [],
      ["Revenue by institution"], ["Institution", "Currency", "Collected amount", "Payments"],
      ...report.revenueByInstitution.map((item) => [item.institution, item.currency, item.amount, item.payments]),
    ];
    const content = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `sst-revenue-report-${report.from}-to-${report.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="sc-page">
      <div className="sc-page-heading">
        <div><div className="sc-eyebrow">Financial reporting</div><h2>Revenue &amp; reports</h2><p>Collected revenue and payment performance from persisted successful payment records.</p></div>
        <button className="sc-button sc-button-primary" disabled={!report.available} onClick={downloadCsv} type="button"><Download size={15} /> Export CSV</button>
      </div>
      <form action="/subscriptions/reports" className="sc-report-filters" method="get">
        <label className="sc-form-field">From<input aria-label="Report start date" name="from" type="date" defaultValue={report.from} /></label>
        <label className="sc-form-field">To<input aria-label="Report end date" name="to" type="date" defaultValue={report.to} /></label>
        <button className="sc-button sc-button-primary" type="submit"><RefreshCw size={14} /> Apply dates</button>
      </form>
      {report.error && <div className="sc-inline-note" role="alert">{report.error}</div>}
      <div className="sc-stat-grid sc-report-kpis">
        <div className="sc-stat-card sc-stat-blue"><span className="sc-stat-label">Verified revenue</span><strong className="sc-stat-value">{revenueText}</strong><small>Successful payments with a recorded paid date</small></div>
        <div className="sc-stat-card sc-stat-green"><span className="sc-stat-label">Successful payments</span><strong className="sc-stat-value">{report.successfulPayments?.toLocaleString("en-IN") ?? "Unavailable"}</strong><small>Paid in selected date range</small></div>
        <div className="sc-stat-card sc-stat-orange"><span className="sc-stat-label">Pending payments</span><strong className="sc-stat-value">{report.pendingPayments?.toLocaleString("en-IN") ?? "Unavailable"}</strong><small>Created in selected date range</small></div>
        <div className="sc-stat-card sc-stat-violet"><span className="sc-stat-label">Failed payments</span><strong className="sc-stat-value">{report.failedPayments?.toLocaleString("en-IN") ?? "Unavailable"}</strong><small>Created in selected date range</small></div>
      </div>
      {report.undatedSuccessfulPayments !== null && report.undatedSuccessfulPayments > 0 && <p className="sc-report-data-note">{report.undatedSuccessfulPayments.toLocaleString("en-IN")} successful payment record(s) have no paid date and are excluded from the date-filtered revenue totals.</p>}
      {report.error && !report.available ? <section className="sc-card"><p className="sc-report-error">Revenue report data could not be loaded. Please try again later.</p></section> : <>
        <section className="sc-card">
          <div className="sc-card-heading"><div><h3>Monthly verified revenue</h3><p>Payment amounts grouped by their recorded paid date. Currency totals stay separate.</p></div>
            {currencies.length > 1 && <label className="sc-form-field sc-report-currency">Currency<select aria-label="Chart currency" className="sc-select" onChange={(event) => setCurrency(event.target.value)} value={selectedCurrency}>{currencies.map((item) => <option key={item}>{item}</option>)}</select></label>}
          </div>
          {months.some((item) => item.amount > 0) ? <div aria-label={`Monthly verified revenue in ${selectedCurrency}`} className="sc-bar-chart sc-revenue-chart" role="img">{months.map((item) => {
            const maximum = Math.max(1, ...months.map((month) => month.amount));
            return <div className="sc-bar-column" key={item.key}><span className="sc-revenue-bar-value">{money(item.amount, selectedCurrency)}</span><span className="sc-bar sc-revenue-bar" style={{ height: `${Math.max(4, item.amount / maximum * 150)}px` }} /><span className="sc-bar-label">{item.label}</span></div>;
          })}</div> : <div className="sc-report-empty"><CircleDollarSign size={24} /><strong>No verified payments in this period</strong><span>Only successful payments with a recorded paid date contribute to this chart.</span></div>}
        </section>
        <div className="sc-dashboard-grid sc-report-lower-grid">
          <section className="sc-card"><div className="sc-card-heading"><div><h3>Payment status breakdown</h3><p>Payment records created during the selected dates.</p></div></div>
            {report.paymentStatuses.length ? <div className="sc-report-status-list">{report.paymentStatuses.map((item) => <div key={item.status}><span>{item.status.replaceAll("_", " ")}</span><strong>{item.count.toLocaleString("en-IN")}</strong></div>)}</div> : <div className="sc-report-empty"><strong>No payment records</strong><span>No payment attempts were created in this date range.</span></div>}
          </section>
          <RevenueTable title="Revenue by subscription plan" nameHeading="Plan" rows={report.revenueByPlan.map((item) => ({ name: item.plan, currency: item.currency, amount: item.amount, payments: item.payments }))} />
        </div>
        <RevenueTable title="Revenue by institution" nameHeading="Institution" rows={report.revenueByInstitution.map((item) => ({ name: item.institution, currency: item.currency, amount: item.amount, payments: item.payments }))} />
      </>}
    </div>
  );
}

function RevenueTable({ title, nameHeading, rows }: {
  title: string;
  nameHeading: string;
  rows: Array<{ name: string; currency: string; amount: number; payments: number }>;
}) {
  return <section className="sc-card"><div className="sc-card-heading"><div><h3>{title}</h3><p>Successful persisted payments in the selected date range.</p></div></div>
    {rows.length ? <div className="sc-table-wrap"><table className="sc-table"><thead><tr><th>{nameHeading}</th><th>Currency</th><th>Collected revenue</th><th>Payments</th></tr></thead><tbody>{rows.map((row) => <tr key={`${row.name}-${row.currency}`}><td>{row.name}</td><td>{row.currency}</td><td>{money(row.amount, row.currency)}</td><td>{row.payments.toLocaleString("en-IN")}</td></tr>)}</tbody></table></div> : <div className="sc-report-empty"><strong>No revenue to group</strong><span>No verified payments were recorded during the selected period.</span></div>}
  </section>;
}
