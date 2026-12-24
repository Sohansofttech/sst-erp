"use client";

import React from "react";
import {
  Building2,
  School,
  GraduationCap,
  BookOpen,
  Sparkles,
  Loader2,
} from "lucide-react";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { useInstitution } from "@/lib/store";
import { cn } from "@/lib/utils";

export { ALL_DIVISIONS_ID };

export type DivisionType = "MONTESSORI" | "SCHOOL" | "HIGHER_SECONDARY" | "COLLEGE";

export interface DivisionOption {
  id: string;
  name: string;
  code: string;
  type: DivisionType;
  status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  isDefault: boolean;
  logoUrl?: string | null;
  academicSettings?: { brandColor?: string; shortName?: string } | null;
}

const TYPE_CONFIG: Record<
  string,
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  MONTESSORI: { label: "Montessori", icon: Sparkles, color: "text-purple-600" },
  SCHOOL: { label: "School", icon: School, color: "text-blue-600" },
  HIGHER_SECONDARY: { label: "Higher Secondary", icon: BookOpen, color: "text-teal-600" },
  COLLEGE: { label: "College", icon: GraduationCap, color: "text-indigo-600" },
  ACADEMY: { label: "Academy", icon: Building2, color: "text-amber-600" },
};

function DivisionIcon({ type, className }: { type: string; className?: string }) {
  const cfg = TYPE_CONFIG[type];
  if (!cfg) return <Building2 className={className} />;
  const Icon = cfg.icon;
  return <Icon className={cn(cfg.color, className)} />;
}

/**
 * Read-only Educational Division context indicator for Institution Admin.
 * Super Admin configures Institution Type & Educational Division centrally;
 * Institution Admin cannot select or switch divisions here.
 */
export function DivisionSwitcher() {
  const {
    divisions,
    activeDivisionId,
    isDivisionsLoading,
  } = useDivision();
  const { institutionKind } = useInstitution();

  const activeDivision =
    divisions.find((d) => d.id === activeDivisionId) ||
    divisions.find((d) => d.isDefault) ||
    divisions[0] ||
    null;

  const fallbackType =
    institutionKind === "SCHOOL"
      ? "SCHOOL"
      : institutionKind === "ACADEMY"
      ? "ACADEMY"
      : "COLLEGE";

  const displayType: string = activeDivision?.type || fallbackType;
  const displayLabel =
    activeDivision?.academicSettings?.shortName ||
    activeDivision?.name ||
    TYPE_CONFIG[displayType]?.label ||
    "College";

  return (
    <div
      role="status"
      aria-label="Configured Educational Division Context"
      title="Configured centrally by Super Admin (read-only)"
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B]"
    >
      {isDivisionsLoading ? (
        <Loader2 className="w-4 h-4 animate-spin text-[#64748B]" />
      ) : (
        <DivisionIcon type={displayType} className="w-4 h-4 shrink-0" />
      )}

      <div className="hidden md:block text-left">
        <span className="text-[10px] uppercase font-semibold text-[#64748B] block leading-none">
          Portal Division
        </span>
        <span className="text-xs font-bold text-[#123B5A] leading-none max-w-[125px] truncate block">
          {isDivisionsLoading ? "Loading..." : displayLabel}
        </span>
      </div>

      <span className="text-xs font-bold text-[#123B5A] md:hidden max-w-[80px] truncate">
        {isDivisionsLoading ? "..." : TYPE_CONFIG[displayType]?.label || "Portal"}
      </span>
    </div>
  );
}
