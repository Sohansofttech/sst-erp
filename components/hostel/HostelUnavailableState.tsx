"use client";

import React from "react";
import { AlertCircle, Database, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface HostelUnavailableStateProps {
  title: string;
  description: string;
  hint?: string;
  variant?: "database" | "error";
  compact?: boolean;
  insideCard?: boolean;
  onRetry?: () => void;
  isRetrying?: boolean;
  action?: React.ReactNode;
}

export function HostelUnavailableState({
  title,
  description,
  hint,
  variant = "database",
  compact = false,
  insideCard = false,
  onRetry,
  isRetrying = false,
  action,
}: HostelUnavailableStateProps) {
  const Icon = variant === "database" ? Database : AlertCircle;
  const iconTone =
    variant === "database"
      ? "bg-amber-50 text-amber-700 border-amber-200"
      : "bg-red-50 text-red-700 border-red-200";

  const body = (
    <div
      role="status"
      className={
        compact
          ? "rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center text-[#64748B]"
          : "px-6 py-12 text-center text-[#64748B]"
      }
    >
      <div
        className={`mx-auto mb-3 flex items-center justify-center rounded-full border ${iconTone} ${
          compact ? "h-10 w-10" : "h-12 w-12"
        }`}
        aria-hidden="true"
      >
        <Icon className={compact ? "h-5 w-5" : "h-6 w-6"} />
      </div>
      <h3 className={compact ? "text-sm font-semibold text-[#1E293B]" : "text-base font-bold text-[#1E293B]"}>
        {title}
      </h3>
      <p className={`mx-auto mt-1.5 max-w-lg ${compact ? "text-xs" : "text-sm"} text-[#475569]`}>
        {description}
      </p>
      {hint && (
        <p className="mx-auto mt-1.5 max-w-lg text-xs text-[#64748B]">
          {hint}
        </p>
      )}
      {(onRetry || action) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-lg border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] gap-1.5"
              disabled={isRetrying}
              onClick={onRetry}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRetrying ? "animate-spin" : ""}`} />
              <span>{isRetrying ? "Retrying…" : "Retry"}</span>
            </Button>
          )}
          {action}
        </div>
      )}
    </div>
  );

  if (insideCard || compact) {
    return body;
  }

  return (
    <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
      <CardContent className="p-0">{body}</CardContent>
    </Card>
  );
}
