"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import {
  Building2,
  RefreshCw,
  Loader2,
  School,
  GraduationCap,
  BookOpen,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  Star,
  Layers,
  Lock,
} from "lucide-react";

export type DivisionType = "MONTESSORI" | "SCHOOL" | "HIGHER_SECONDARY" | "COLLEGE" | "ACADEMY";
export type DivisionStatus = "ACTIVE" | "INACTIVE" | "ARCHIVED";

export interface DivisionRecord {
  id: string;
  name: string;
  code: string;
  slug: string;
  type: DivisionType;
  status: DivisionStatus;
  isDefault: boolean;
  description?: string | null;
  logoUrl?: string | null;
  academicSettings?: {
    brandColor?: string;
    shortName?: string;
    tagline?: string;
    affiliationNumber?: string;
    boardOrUniversity?: string;
    termSystem?: string;
    gradingSystem?: string;
    [key: string]: unknown;
  } | null;
  createdAt: string;
  _count?: {
    classes: number;
    departments?: number;
    courses?: number;
    students: number;
    enrollments: number;
    feeInvoices: number;
    staffAssignments: number;
    memberships: number;
  };
}

type DivisionSummaryFilter = "all" | "active" | "default" | "types";

const TYPE_CONFIG: Record<
  DivisionType,
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  MONTESSORI: { label: "Montessori / Early", icon: Sparkles, color: "bg-purple-100 text-purple-800 border-purple-200" },
  SCHOOL: { label: "K-10 School", icon: School, color: "bg-blue-100 text-blue-800 border-blue-200" },
  HIGHER_SECONDARY: { label: "Higher Secondary (+1/+2)", icon: BookOpen, color: "bg-teal-100 text-teal-800 border-teal-200" },
  COLLEGE: { label: "Higher Education / College", icon: GraduationCap, color: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  ACADEMY: { label: "Academy / Vocational", icon: Building2, color: "bg-amber-100 text-amber-800 border-amber-200" },
};

export default function DivisionsContextPage() {
  const [divisions, setDivisions] = useState<DivisionRecord[]>([]);
  const [summaryFilter, setSummaryFilter] = useState<DivisionSummaryFilter>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailure, setLoadFailure] = useState<{
    status: number;
    code?: string;
    message: string;
  } | null>(null);

  const fetchDivisions = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setLoadFailure(null);
    try {
      const res = await fetch("/api/admin/divisions", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        const status = res.status;
        const code = typeof json?.code === "string" ? json.code : undefined;
        let friendlyMessage = json?.error || "Failed to load divisions.";
        if (status === 401) {
          friendlyMessage = "Your session has expired. Please sign in again.";
        } else if (status === 402 || code === "SUBSCRIPTION_EXPIRED" || code === "SUBSCRIPTION_REQUIRED") {
          friendlyMessage = "An active subscription is required to view educational division details.";
        } else if (status === 403) {
          friendlyMessage = "You do not have permission to view educational division details.";
        }
        setLoadFailure({ status, code, message: friendlyMessage });
        setError(friendlyMessage);
        setDivisions([]);
        return;
      }
      setDivisions(json.data || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load educational divisions.";
      setLoadFailure({ status: 500, message: msg });
      setError(msg);
      setDivisions([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDivisions();
  }, [fetchDivisions]);

  const activeDivisionCount = divisions.filter((division) => division.status === "ACTIVE").length;
  const defaultDivision = divisions.find((division) => division.isDefault) || divisions[0];
  const divisionTypes = Array.from(new Set(divisions.map((division) => division.type))).sort((a, b) => {
    const labelA = TYPE_CONFIG[a]?.label || a;
    const labelB = TYPE_CONFIG[b]?.label || b;
    return labelA.localeCompare(labelB);
  });

  const visibleDivisions = (() => {
    switch (summaryFilter) {
      case "active":
        return divisions.filter((division) => division.status === "ACTIVE");
      case "default":
        return defaultDivision ? [defaultDivision] : [];
      case "types":
        return divisionTypes.flatMap((divisionType) =>
          divisions.filter((division) => division.type === divisionType)
        );
      default:
        return divisions;
    }
  })();

  const summaryFilterLabel = {
    all: "all configured divisions",
    active: "active divisions",
    default: "the primary division",
    types: "divisions grouped by type",
  }[summaryFilter];

  return (
    <div className="space-y-6 p-4 md:p-6 max-w-7xl mx-auto">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-gray-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 flex items-center gap-2">
            <Building2 className="h-6 w-6 text-indigo-600" />
            Educational Divisions
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Read-only overview of educational division configuration assigned by Super Admin.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            <Lock className="h-3.5 w-3.5 text-slate-500" />
            Managed by Super Admin
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchDivisions}
            disabled={isLoading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Central Authority Notice */}
      <Alert variant="info" className="border-indigo-200 bg-indigo-50/70 text-indigo-950">
        <div className="flex items-start gap-2.5 text-xs">
          <Lock className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
          <div>
            <strong>Centrally Managed Configuration:</strong> Your institution type and educational division are configured by Super Admin to govern portal workflows and modules automatically. Contact platform support if this structure needs adjustment.
          </div>
        </div>
      </Alert>

      {/* Global Alerts */}
      {error && (
        <Alert variant="error" className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <div className="flex items-center gap-2">
            {(loadFailure?.status === 402 ||
              loadFailure?.code === "SUBSCRIPTION_EXPIRED" ||
              loadFailure?.code === "SUBSCRIPTION_REQUIRED") && (
              <Link href="/admin/subscriptions" target="_blank" rel="noopener noreferrer">
                <Button variant="outline" size="sm">
                  View Subscriptions
                </Button>
              </Link>
            )}
            {loadFailure && (
              <Button variant="outline" size="sm" onClick={fetchDivisions} disabled={isLoading}>
                Retry
              </Button>
            )}
          </div>
        </Alert>
      )}

      {/* Overview Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <InteractiveSummaryCard
          label="Configured Divisions"
          value={loadFailure ? "—" : divisions.length}
          icon={<Layers className="h-5 w-5" />}
          accent="indigo"
          selected={summaryFilter === "all"}
          preventTextSelection
          onClick={() => setSummaryFilter("all")}
          ariaLabel={loadFailure ? "Configured Divisions unavailable" : `Show all divisions (${divisions.length})`}
          disabled={isLoading || Boolean(loadFailure)}
        />
        <InteractiveSummaryCard
          label="Active Divisions"
          value={loadFailure ? "—" : activeDivisionCount}
          icon={<ShieldCheck className="h-5 w-5" />}
          accent="green"
          selected={summaryFilter === "active"}
          preventTextSelection
          onClick={() => setSummaryFilter("active")}
          ariaLabel={loadFailure ? "Active Divisions unavailable" : `Show active divisions (${activeDivisionCount})`}
          disabled={isLoading || Boolean(loadFailure)}
        />
        <InteractiveSummaryCard
          label="Primary Division"
          value={loadFailure ? "—" : defaultDivision?.name || "None"}
          icon={<Star className="h-5 w-5" />}
          accent="amber"
          selected={summaryFilter === "default"}
          preventTextSelection
          onClick={() => setSummaryFilter("default")}
          ariaLabel={
            loadFailure
              ? "Primary Division unavailable"
              : defaultDivision
              ? `Show primary division: ${defaultDivision.name}`
              : "No primary division configured"
          }
          disabled={isLoading || Boolean(loadFailure)}
        />
        <InteractiveSummaryCard
          label="Division Types"
          value={loadFailure ? "—" : divisionTypes.length}
          icon={<Sparkles className="h-5 w-5" />}
          accent="purple"
          selected={summaryFilter === "types"}
          preventTextSelection
          onClick={() => setSummaryFilter("types")}
          ariaLabel={
            loadFailure
              ? "Division Types unavailable"
              : `Show divisions grouped by type (${divisionTypes.length} types)`
          }
          disabled={isLoading || Boolean(loadFailure)}
        />
      </div>

      {/* Read-Only Divisions Table */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Assigned Divisions ({loadFailure ? "—" : visibleDivisions.length})
          </h2>
          {summaryFilter !== "all" && (
            <div className="flex items-center gap-3 text-xs leading-5 text-slate-500" aria-live="polite">
              <span>Showing {summaryFilterLabel}</span>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setSummaryFilter("all")}
              >
                Show all
              </Button>
            </div>
          )}
        </div>
        {isLoading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500 shadow-sm">
            <Loader2 className="mb-2 h-8 w-8 animate-spin text-indigo-600" />
            <p className="text-sm">Loading division context...</p>
          </div>
        ) : (
          <Table className="min-w-[960px] table-fixed">
            <TableHeader className="bg-slate-50">
              <TableRow className="hover:bg-slate-50">
                <TableHead>Division Name & Details</TableHead>
                <TableHead>Code & Slug</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Linked Records</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {divisions.length === 0 ? (
                <TableEmpty
                  colSpan={5}
                  message="No educational divisions configured yet. Platform Super Admin controls division setup."
                />
              ) : visibleDivisions.length === 0 ? (
                <TableEmpty
                  colSpan={5}
                  message="No matching educational divisions are available."
                />
              ) : (
                visibleDivisions.map((div, index) => {
                  const typeInfo = TYPE_CONFIG[div.type] || {
                    label: div.type,
                    icon: Building2,
                    color: "bg-gray-100 text-gray-800",
                  };
                  const IconComp = typeInfo.icon;
                  const branding = div.academicSettings || {};
                  const startsTypeGroup =
                    summaryFilter === "types" &&
                    (index === 0 || visibleDivisions[index - 1].type !== div.type);

                  return (
                    <React.Fragment key={div.id}>
                      {startsTypeGroup && (
                        <TableRow className="bg-slate-50 hover:bg-slate-50">
                          <TableCell
                            colSpan={5}
                            className="py-2 text-xs font-semibold uppercase tracking-wide text-slate-600"
                          >
                            {typeInfo.label}
                          </TableCell>
                        </TableRow>
                      )}
                      <TableRow className="hover:bg-gray-50/80 transition-colors">
                        <TableCell className="align-top">
                          <div className="flex min-w-0 items-start gap-3">
                            <div
                              className="mt-0.5 h-10 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: branding.brandColor || "#cbd5e1" }}
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="break-words font-semibold text-gray-900">{div.name}</span>
                                {div.isDefault && (
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-200 bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">
                                    <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                    Primary
                                  </span>
                                )}
                              </div>
                              {div.description && (
                                <p className="break-words text-xs text-gray-500">{div.description}</p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex min-w-0 flex-col items-start gap-1">
                            <span className="max-w-full whitespace-nowrap rounded bg-gray-100 px-1.5 py-0.5 font-mono text-xs font-bold text-gray-700">
                              {div.code}
                            </span>
                            <span className="max-w-full break-all font-mono text-xs text-gray-400">
                              /{div.slug}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          <span
                            className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${typeInfo.color}`}
                          >
                            <IconComp className="h-3.5 w-3.5 shrink-0" />
                            {typeInfo.label}
                          </span>
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge
                            variant={
                              div.status === "ACTIVE"
                                ? "success"
                                : div.status === "ARCHIVED"
                                ? "destructive"
                                : "secondary"
                            }
                            className="whitespace-nowrap text-xs capitalize"
                          >
                            {div.status.toLowerCase()}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0 space-y-0.5 text-xs text-gray-600">
                            <div>
                              <strong>{div._count?.departments ?? 0}</strong> depts ·{" "}
                              <strong>{div._count?.courses ?? 0}</strong> courses ·{" "}
                              <strong>{div._count?.classes ?? 0}</strong> classes ·{" "}
                              <strong>{div._count?.students ?? 0}</strong> students
                            </div>
                            <div className="text-gray-400">
                              {div._count?.enrollments ?? 0} enrollments · {div._count?.feeInvoices ?? 0} invoices
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    </React.Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
