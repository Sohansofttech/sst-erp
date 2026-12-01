import * as React from "react"
import { AlertCircle, Inbox, RefreshCw } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

export function Skeleton({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("animate-pulse rounded-xl bg-muted/80", className)}
      {...props}
    />
  )
}

export interface LoadingStateProps {
  title?: string
  description?: string
  compact?: boolean
  rows?: number
  className?: string
}

export function LoadingState({
  title = "Loading data...",
  description = "Please wait while we fetch the latest records.",
  compact = false,
  rows = 3,
  className,
}: LoadingStateProps) {
  return (
    <Card
      role="status"
      aria-live="polite"
      className={cn(
        "rounded-2xl border border-border bg-card shadow-xs",
        className
      )}
    >
      <CardContent
        className={cn(
          "space-y-4",
          compact ? "py-5 px-5" : "py-8 px-6"
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            {description && (
              <p className="text-xs text-muted-foreground">{description}</p>
            )}
          </div>
          <Skeleton className="h-8 w-24 shrink-0 rounded-lg" />
        </div>
        <div className="space-y-2.5">
          {Array.from({ length: compact ? Math.min(rows, 2) : rows }).map(
            (_, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-muted/20 p-3.5"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-3.5 w-2/5 rounded-md" />
                    <Skeleton className="h-3 w-3/5 rounded-md" />
                  </div>
                </div>
                <Skeleton className="h-6 w-16 shrink-0 rounded-full" />
              </div>
            )
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export interface EmptyStateProps {
  title?: string
  description?: string
  icon?: React.ReactNode
  action?: React.ReactNode
  actionLabel?: string
  onAction?: () => void
  compact?: boolean
  className?: string
}

export function EmptyState({
  title = "No records found",
  description = "There are no items to display here yet.",
  icon,
  action,
  actionLabel,
  onAction,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <Card
      className={cn(
        "rounded-2xl border border-dashed border-border bg-card shadow-none",
        className
      )}
    >
      <CardContent
        className={cn(
          "flex flex-col items-center justify-center text-center",
          compact ? "py-8 px-5" : "py-12 px-6"
        )}
      >
        <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-muted/60 text-muted-foreground [&_svg]:size-5">
          {icon ?? <Inbox />}
        </div>
        <h3 className="mt-4 text-base font-bold text-foreground sm:text-[17px]">
          {title}
        </h3>
        {description && (
          <p className="mt-1 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
        {(action || (actionLabel && onAction)) && (
          <div className="mt-5">
            {action ?? (
              <Button type="button" size="sm" onClick={onAction}>
                {actionLabel}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export interface ErrorStateProps {
  title?: string
  description?: string
  onRetry?: () => void
  retryLabel?: string
  compact?: boolean
  className?: string
}

export function ErrorState({
  title = "Something went wrong",
  description = "We could not load this section. Please try again.",
  onRetry,
  retryLabel = "Try again",
  compact = false,
  className,
}: ErrorStateProps) {
  return (
    <Card
      role="alert"
      className={cn(
        "rounded-2xl border border-rose-200 bg-card shadow-none dark:border-rose-500/30",
        className
      )}
    >
      <CardContent
        className={cn(
          "flex flex-col items-center justify-center text-center",
          compact ? "py-8 px-5" : "py-12 px-6"
        )}
      >
        <div className="flex size-12 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400">
          <AlertCircle className="size-5" />
        </div>
        <h3 className="mt-4 text-base font-bold text-foreground sm:text-[17px]">
          {title}
        </h3>
        {description && (
          <p className="mt-1 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
        {onRetry && (
          <Button
            type="button"
            variant="outline"
            onClick={onRetry}
            className="mt-5 rounded-xl"
          >
            <RefreshCw className="size-4" />
            {retryLabel}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

