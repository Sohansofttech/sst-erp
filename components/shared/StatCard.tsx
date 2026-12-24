import * as React from "react"
import { TrendingDown, TrendingUp } from "lucide-react"

import { cn } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { Badge as SharedBadge } from "./Badge"

export type StatCardTone =
  | "neutral"
  | "primary"
  | "brand"
  | "teal"
  | "success"
  | "warning"
  | "error"
  | "navy"
  | "darkNavy"

const NEUTRAL_CHIP_CLASS =
  "border-border bg-muted/70 text-foreground/80 dark:bg-muted/50 dark:text-foreground"

const TONE_CLASSES: Record<StatCardTone, string> = {
  neutral: NEUTRAL_CHIP_CLASS,
  primary: NEUTRAL_CHIP_CLASS,
  brand: NEUTRAL_CHIP_CLASS,
  teal: NEUTRAL_CHIP_CLASS,
  navy: NEUTRAL_CHIP_CLASS,
  darkNavy: NEUTRAL_CHIP_CLASS,
  success:
    "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300",
  warning:
    "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300",
  error:
    "border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300",
}

export interface StatCardTrend {
  value: string
  direction?: "up" | "down" | "neutral"
  label?: string
}

export interface StatCardProps {
  title?: string
  label?: string
  value: string | number
  subtitle?: string
  /** Optional override for the subtitle element classes (e.g. to allow wrapping). */
  subtitleClassName?: string
  description?: string
  helperText?: string
  icon?: React.ReactNode
  tone?: StatCardTone
  /** Kept for API compatibility; all stat cards use a consistent neutral surface. */
  variant?: "default" | "dark"
  trend?: StatCardTrend
  badgeText?: string
  badgeVariant?: "success" | "warning" | "error" | "info" | "brand" | "neutral"
  onClick?: () => void
  active?: boolean
  className?: string
}

export function StatCard({
  title,
  label,
  value,
  subtitle,
  subtitleClassName,
  description,
  helperText,
  icon,
  tone = "neutral",
  variant: _variant,
  trend,
  badgeText,
  badgeVariant = "info",
  onClick,
  active = false,
  className,
}: StatCardProps) {
  const displayTitle = title ?? label ?? ""
  const displaySubtitle = subtitle ?? description ?? helperText
  const direction = trend?.direction ?? "neutral"

  const handleKeyDown = onClick
    ? (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onClick()
        }
      }
    : undefined

  return (
    <Card
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-pressed={onClick ? active : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className={cn(
        "gap-0 rounded-2xl border border-border bg-card py-5 text-card-foreground shadow-xs transition-all hover:shadow-sm",
        onClick &&
          "cursor-pointer hover:-translate-y-0.5 hover:border-[#F5A000]/70 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A000]",
        active && "border-[#F5A000] ring-2 ring-[#F5A000]/30 bg-amber-50/20",
        className
      )}
    >
      <CardContent className="flex items-start justify-between gap-4 px-5 py-0">
        <div className="min-w-0 space-y-1.5">
          <p
            className="truncate text-[13px] font-semibold tracking-normal text-muted-foreground"
            title={displayTitle}
          >
            {displayTitle}
          </p>
          <div className="flex flex-wrap items-baseline gap-2">
            <p className="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
              {value}
            </p>
            {badgeText && (
              <SharedBadge variant={badgeVariant} size="sm">
                {badgeText}
              </SharedBadge>
            )}
          </div>

          {(trend || displaySubtitle) && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {trend && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
                    direction === "up"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : direction === "down"
                        ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                        : "bg-muted text-muted-foreground"
                  )}
                >
                  {direction === "up" ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : direction === "down" ? (
                    <TrendingDown className="h-3 w-3" />
                  ) : null}
                  {trend.value}
                  {trend.label && (
                    <span className="font-normal text-muted-foreground">
                      {trend.label}
                    </span>
                  )}
                </span>
              )}
              {displaySubtitle && (
                <span className={cn("truncate text-xs text-muted-foreground", subtitleClassName)}>
                  {displaySubtitle}
                </span>
              )}
            </div>
          )}
        </div>

        {icon && (
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border [&_svg]:size-5",
              TONE_CLASSES[tone]
            )}
          >
            {icon}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
