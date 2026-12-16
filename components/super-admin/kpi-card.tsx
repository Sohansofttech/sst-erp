import Link from "next/link";
import type { LucideIcon } from "lucide-react";

export type KpiTone = "blue" | "green" | "violet" | "orange" | "teal" | "navy" | "red";

export type SuperAdminKpiCardProps = {
  label: string;
  value: string | number;
  note?: string;
  icon: LucideIcon;
  tone?: KpiTone;
  href?: string;
  onClick?: () => void;
  loading?: boolean;
  empty?: boolean;
  emptyText?: string;
  iconPosition?: "left" | "right";
  className?: string;
};

export function SuperAdminKpiCard({
  label,
  value,
  note,
  icon: Icon,
  tone = "blue",
  href,
  onClick,
  loading = false,
  empty = false,
  emptyText = "No records",
  iconPosition = "right",
  className = "",
}: SuperAdminKpiCardProps) {
  if (loading) {
    return <SuperAdminKpiSkeleton iconPosition={iconPosition} className={className} />;
  }

  const content = (
    <>
      <div className={`sa-stat-top ${iconPosition === "left" ? "sa-stat-top-left" : ""}`}>
        {iconPosition === "left" && (
          <span className={`sa-stat-icon sa-stat-icon-${tone}`} aria-hidden="true">
            <Icon size={18} strokeWidth={1.9} />
          </span>
        )}
        <span className="sa-stat-label" title={label}>
          {label}
        </span>
        {iconPosition === "right" && (
          <span className={`sa-stat-icon sa-stat-icon-${tone}`} aria-hidden="true">
            <Icon size={18} strokeWidth={1.9} />
          </span>
        )}
      </div>
      <div className="sa-stat-body">
        <div className={`sa-stat-value ${empty ? "sa-stat-value-empty" : ""}`} title={String(value)}>
          {empty ? emptyText : value}
        </div>
        {note && (
          <div className="sa-stat-note" title={note}>
            {note}
          </div>
        )}
      </div>
    </>
  );

  if (href) {
    return (
      <Link className={`sa-card sa-stat sa-stat-link ${className}`} href={href}>
        {content}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" className={`sa-card sa-stat sa-stat-link sa-stat-link-button ${className}`} onClick={onClick}>
        {content}
      </button>
    );
  }

  return <article className={`sa-card sa-stat ${className}`}>{content}</article>;
}

export function SuperAdminKpiSkeleton({
  iconPosition = "right",
  className = "",
}: { iconPosition?: "left" | "right"; className?: string } = {}) {
  return (
    <div className={`sa-card sa-stat sa-stat-skeleton ${className}`} aria-hidden="true">
      <div className={`sa-stat-top ${iconPosition === "left" ? "sa-stat-top-left" : ""}`}>
        {iconPosition === "left" && <span className="sa-stat-icon sa-skeleton-box" />}
        <span className="sa-skeleton-line sa-skeleton-w-60" />
        {iconPosition === "right" && <span className="sa-stat-icon sa-skeleton-box" />}
      </div>
      <div className="sa-stat-body">
        <span className="sa-skeleton-line sa-skeleton-h-lg sa-skeleton-w-45" />
        <span className="sa-skeleton-line sa-skeleton-w-75" />
      </div>
    </div>
  );
}
