import type { ReactNode, CSSProperties } from "react";
import { cn } from "@/lib/utils";

type SummaryCardAccent = "indigo" | "green" | "amber" | "purple" | "navy" | "teal" | "slate" | "red" | "brand";

interface SummaryCardProps {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  accent: SummaryCardAccent;
  selected?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  description?: ReactNode;
  disabled?: boolean;
  preventTextSelection?: boolean;
  /** Optional additional classes merged onto the root card element. Default behavior is unchanged when omitted. */
  className?: string;
  /** Optional inline styles merged onto the root card element (e.g. a scoped border-radius override). Default behavior is unchanged when omitted. */
  style?: CSSProperties;
}

const accentStyles: Record<SummaryCardAccent, { icon: string; value: string; selected: string; focus: string }> = {
  indigo: {
    icon: "bg-indigo-50 text-indigo-700",
    value: "text-indigo-700",
    selected: "border-indigo-300 bg-indigo-50/40",
    focus: "focus-visible:ring-indigo-500",
  },
  green: {
    icon: "bg-green-50 text-green-700",
    value: "text-green-700",
    selected: "border-green-300 bg-green-50/40",
    focus: "focus-visible:ring-green-500",
  },
  amber: {
    icon: "bg-amber-50 text-amber-700",
    value: "text-amber-700",
    selected: "border-amber-300 bg-amber-50/40",
    focus: "focus-visible:ring-amber-500",
  },
  purple: {
    icon: "bg-purple-50 text-purple-700",
    value: "text-purple-700",
    selected: "border-purple-300 bg-purple-50/40",
    focus: "focus-visible:ring-purple-500",
  },
  navy: {
    icon: "bg-sky-50 text-[#123B5A]",
    value: "text-[#123B5A]",
    selected: "border-[#123B5A]/30 bg-sky-50/40",
    focus: "focus-visible:ring-[#123B5A]",
  },
  teal: {
    icon: "bg-teal-50 text-teal-700",
    value: "text-teal-700",
    selected: "border-teal-300 bg-teal-50/40",
    focus: "focus-visible:ring-teal-500",
  },
  slate: {
    icon: "bg-slate-100 text-slate-600",
    value: "text-slate-600",
    selected: "border-slate-300 bg-slate-50",
    focus: "focus-visible:ring-slate-500",
  },
  red: {
    icon: "bg-red-50 text-red-700",
    value: "text-red-700",
    selected: "border-red-300 bg-red-50/40",
    focus: "focus-visible:ring-red-500",
  },
  brand: {
    icon: "bg-slate-50",
    value: "",
    selected: "",
    focus: "focus-visible:ring-[var(--admin-primary-btn)]",
  },
};

function SummaryCardContent({
  label,
  value,
  icon,
  accent,
  description,
  preventTextSelection = false,
}: SummaryCardProps) {
  const styles = accentStyles[accent];

  return (
    <>
      <span className={`min-w-0 ${preventTextSelection ? "select-none" : ""}`}>
        <span className="block text-xs font-medium leading-5 text-slate-600">{label}</span>
        <span
          className={`mt-1 block break-words text-2xl font-semibold leading-7 ${styles.value}`}
          style={accent === "brand" ? { color: "var(--admin-primary-btn)" } : undefined}
        >{value}</span>
        {description && <span className="mt-1 block text-[11px] leading-4 text-slate-500">{description}</span>}
      </span>
      <span
        aria-hidden="true"
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${styles.icon} ${accent === "brand" ? "text-[var(--admin-primary-btn)]" : ""}`}
        style={accent === "brand" ? { backgroundColor: "color-mix(in srgb, var(--admin-primary-btn) 12%, white)" } : undefined}
      >
        {icon}
      </span>
    </>
  );
}

const cardLayout = "flex h-full min-h-[112px] w-full items-center justify-between gap-4 rounded-lg border px-4 py-4 text-left";

export function SummaryMetricCard({
  label,
  value,
  icon,
  accent,
  description,
  preventTextSelection,
  className,
  style,
}: SummaryCardProps) {
  return (
    <article
      className={cn(cardLayout, "border-slate-200 bg-white shadow-sm", className)}
      style={style}
    >
      <SummaryCardContent
        label={label}
        value={value}
        icon={icon}
        accent={accent}
        description={description}
        preventTextSelection={preventTextSelection}
      />
    </article>
  );
}

export function InteractiveSummaryCard({
  label,
  value,
  icon,
  accent,
  selected = false,
  onClick,
  ariaLabel,
  description,
  disabled = false,
  preventTextSelection,
  className,
  style,
}: SummaryCardProps) {
  const styles = accentStyles[accent];

  const brandSelectedStyle =
    accent === "brand" && selected
      ? {
          borderColor: "var(--admin-primary-btn)",
          backgroundColor: "color-mix(in srgb, var(--admin-primary-btn) 7%, white)",
        }
      : {};

  if (!onClick) {
    return (
      <SummaryMetricCard
        label={label}
        value={value}
        icon={icon}
        accent={accent}
        description={description}
        preventTextSelection={preventTextSelection}
        className={className}
        style={style}
      />
    );
  }

  return (
    <button
      type="button"
      data-button-style="preserve"
      aria-label={ariaLabel}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        cardLayout,
        "cursor-pointer shadow-sm transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50/70 hover:shadow",
        selected ? styles.selected : "border-slate-200 bg-white",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        styles.focus,
        "disabled:cursor-wait disabled:opacity-70",
        className
      )}
      style={{ ...brandSelectedStyle, ...style }}
    >
      <SummaryCardContent
        label={label}
        value={value}
        icon={icon}
        accent={accent}
        description={description}
        preventTextSelection={preventTextSelection}
      />
    </button>
  );
}
