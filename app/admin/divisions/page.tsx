"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useDivision } from "@/lib/division-store";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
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
  Plus,
  Edit2,
  Trash2,
  CheckCircle,
  RefreshCw,
  Loader2,
  School,
  GraduationCap,
  BookOpen,
  Award,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  Star,
  Layers,
  Palette,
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
    [key: string]: any;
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

const TYPE_CONFIG: Record<DivisionType, { label: string; icon: React.ComponentType<{ className?: string }>; color: string }> = {
  MONTESSORI: { label: "Montessori / Early", icon: Sparkles, color: "bg-purple-100 text-purple-800 border-purple-200" },
  SCHOOL: { label: "K-10 School", icon: School, color: "bg-blue-100 text-blue-800 border-blue-200" },
  HIGHER_SECONDARY: { label: "Higher Secondary (+1/+2)", icon: BookOpen, color: "bg-teal-100 text-teal-800 border-teal-200" },
  COLLEGE: { label: "Higher Education / College", icon: GraduationCap, color: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  ACADEMY: { label: "Vocational Academy", icon: Award, color: "bg-amber-100 text-amber-800 border-amber-200" },
};

export default function DivisionsManagementPage() {
  const { refreshDivisions } = useDivision();
  const [divisions, setDivisions] = useState<DivisionRecord[]>([]);
  const [summaryFilter, setSummaryFilter] = useState<DivisionSummaryFilter>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailure, setLoadFailure] = useState<{
    status: number;
    code?: string;
    message: string;
  } | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDivision, setEditingDivision] = useState<DivisionRecord | null>(null);

  // Form fields
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [slug, setSlug] = useState("");
  const [type, setType] = useState<DivisionType>("COLLEGE");
  const [status, setStatus] = useState<DivisionStatus>("ACTIVE");
  const [isDefault, setIsDefault] = useState(false);
  const [description, setDescription] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [brandColor, setBrandColor] = useState("#2563eb");
  const [shortName, setShortName] = useState("");
  const [tagline, setTagline] = useState("");
  const [affiliationNumber, setAffiliationNumber] = useState("");
  const [boardOrUniversity, setBoardOrUniversity] = useState("");
  const [termSystem, setTermSystem] = useState("SEMESTER");

  // Delete/Archive confirmation modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [divisionToDelete, setDivisionToDelete] = useState<DivisionRecord | null>(null);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState<string | null>(null);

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
          friendlyMessage = "Your session has expired. Please sign in again to manage educational divisions.";
        } else if (status === 402 || code === "SUBSCRIPTION_EXPIRED" || code === "SUBSCRIPTION_REQUIRED") {
          friendlyMessage =
            json?.error ||
            "An active subscription or valid trial is required to view and manage educational divisions.";
        } else if (status === 403) {
          friendlyMessage =
            json?.error || "You do not have permission to access educational divisions.";
        } else if (status >= 500) {
          friendlyMessage =
            "Educational divisions could not be loaded right now. Please try again.";
        }
        setLoadFailure({ status, code, message: friendlyMessage });
        setError(friendlyMessage);
        return;
      }
      setDivisions(json.data || []);
    } catch {
      const message = "Unable to reach the server while loading educational divisions. Please retry.";
      setLoadFailure({ status: 0, message });
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDivisions();
  }, [fetchDivisions]);

  const activeDivisionCount = divisions.filter((division) => division.status === "ACTIVE").length;
  const defaultDivision = divisions.find((division) => division.isDefault);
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
        return divisions.filter((division) => division.isDefault);
      case "types":
        return divisionTypes.flatMap((divisionType) =>
          divisions.filter((division) => division.type === divisionType),
        );
      default:
        return divisions;
    }
  })();

  const summaryFilterLabel = {
    all: "all divisions",
    active: "active divisions",
    default: "the default division",
    types: "divisions grouped by type",
  }[summaryFilter];

  const handleOpenCreateModal = () => {
    setEditingDivision(null);
    setName("");
    setCode("");
    setSlug("");
    setType("COLLEGE");
    setStatus("ACTIVE");
    setIsDefault(divisions.length === 0);
    setDescription("");
    setLogoUrl("");
    setBrandColor("#2563eb");
    setShortName("");
    setTagline("");
    setAffiliationNumber("");
    setBoardOrUniversity("");
    setTermSystem("SEMESTER");
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (div: DivisionRecord) => {
    setEditingDivision(div);
    setName(div.name);
    setCode(div.code);
    setSlug(div.slug);
    setType(div.type);
    setStatus(div.status);
    setIsDefault(div.isDefault);
    setDescription(div.description || "");
    setLogoUrl(div.logoUrl || "");
    setBrandColor(div.academicSettings?.brandColor || "#2563eb");
    setShortName(div.academicSettings?.shortName || "");
    setTagline(div.academicSettings?.tagline || "");
    setAffiliationNumber(div.academicSettings?.affiliationNumber || "");
    setBoardOrUniversity(div.academicSettings?.boardOrUniversity || "");
    setTermSystem(div.academicSettings?.termSystem || (div.type === "COLLEGE" ? "SEMESTER" : "TERM"));
    setIsModalOpen(true);
  };

  const handleSaveDivision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Division name is required.");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessMessage(null);

    const payload = {
      name: name.trim(),
      code: code.trim() || undefined,
      slug: slug.trim() || undefined,
      type,
      status,
      isDefault,
      description: description.trim() || null,
      logoUrl: logoUrl.trim() || null,
      academicSettings: {
        brandColor,
        shortName: shortName.trim() || undefined,
        tagline: tagline.trim() || undefined,
        affiliationNumber: affiliationNumber.trim() || undefined,
        boardOrUniversity: boardOrUniversity.trim() || undefined,
        termSystem,
      },
    };

    try {
      const url = editingDivision ? `/api/admin/divisions/${editingDivision.id}` : "/api/admin/divisions";
      const method = editingDivision ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save division.");
      }

      setSuccessMessage(editingDivision ? "Division updated successfully." : "Division created successfully.");
      setIsModalOpen(false);
      await fetchDivisions();
      refreshDivisions();
    } catch (err: any) {
      setError(err.message || "Failed to save division.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleStatus = async (div: DivisionRecord) => {
    const nextStatus = div.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`/api/admin/divisions/${div.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update division status.");
      }
      setSuccessMessage(`Division "${div.name}" is now ${nextStatus}.`);
      await fetchDivisions();
      refreshDivisions();
    } catch (err: any) {
      setError(err.message || "Failed to toggle status.");
    }
  };

  const handleSetDefault = async (div: DivisionRecord) => {
    if (div.isDefault) return;
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`/api/admin/divisions/${div.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to set default division.");
      }
      setSuccessMessage(`"${div.name}" set as the default educational division.`);
      await fetchDivisions();
      refreshDivisions();
    } catch (err: any) {
      setError(err.message || "Failed to set default division.");
    }
  };

  const handleConfirmDelete = async (forceArchive = false) => {
    if (!divisionToDelete) return;
    setIsSubmitting(true);
    setDeleteErrorMessage(null);

    try {
      const res = await fetch(`/api/admin/divisions/${divisionToDelete.id}${forceArchive ? "?archive=true" : ""}`, {
        method: "DELETE",
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        if (json.requiresArchival) {
          setDeleteErrorMessage(json.error);
          return;
        }
        throw new Error(json.error || "Failed to delete division.");
      }

      setSuccessMessage(json.message || "Division deleted/archived successfully.");
      setDeleteModalOpen(false);
      setDivisionToDelete(null);
      await fetchDivisions();
      refreshDivisions();
    } catch (err: any) {
      setDeleteErrorMessage(err.message || "Operation failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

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
            Configure schools, colleges, and specialized academic wings under your institution.
          </p>
        </div>
        <div className="flex items-center gap-2">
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
          <Button
            onClick={handleOpenCreateModal}
            size="sm"
            className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <Plus className="h-4 w-4" />
            Add Division
          </Button>
        </div>
      </div>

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
              <Link href="/admin/subscriptions">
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
            <Button variant="ghost" size="sm" onClick={() => setError(null)}>
              Dismiss
            </Button>
          </div>
        </Alert>
      )}

      {successMessage && (
        <Alert variant="success" className="border-green-200 bg-green-50 text-green-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle className="h-4 w-4 text-green-600" />
            <span>{successMessage}</span>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setSuccessMessage(null)}>Dismiss</Button>
        </Alert>
      )}

      {/* Overview Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <InteractiveSummaryCard
          label="Total Divisions"
          value={loadFailure ? "—" : divisions.length}
          icon={<Layers className="h-5 w-5" />}
          accent="indigo"
          selected={summaryFilter === "all"}
          preventTextSelection
          onClick={() => setSummaryFilter("all")}
          ariaLabel={loadFailure ? "Total Divisions unavailable" : `Show all divisions (${divisions.length})`}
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
          label="Default Division"
          value={loadFailure ? "—" : defaultDivision?.name || "None"}
          icon={<Star className="h-5 w-5" />}
          accent="amber"
          selected={summaryFilter === "default"}
          preventTextSelection
          onClick={() => setSummaryFilter("default")}
          ariaLabel={loadFailure ? "Default Division unavailable" : defaultDivision ? `Show default division: ${defaultDivision.name}` : "Show default division; none configured"}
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
          ariaLabel={loadFailure ? "Division Types unavailable" : `Show divisions grouped by type (${divisionTypes.length} types)`}
          disabled={isLoading || Boolean(loadFailure)}
        />
      </div>

      {/* Main Divisions Table */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Registered Divisions ({loadFailure ? "—" : visibleDivisions.length})
          </h2>
          {summaryFilter !== "all" && (
            <div className="flex items-center gap-3 text-xs leading-5 text-slate-500" aria-live="polite">
              <span>Showing {summaryFilterLabel}</span>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setSummaryFilter("all")}
                className="rounded-md border-slate-300 bg-white px-3 font-medium text-[#123B5A] hover:border-slate-400 hover:bg-slate-50 hover:text-[#0D2B42] active:bg-slate-100 focus-visible:ring-2 focus-visible:ring-[#123B5A] focus-visible:ring-offset-2"
              >
                Show all
              </Button>
            </div>
          )}
        </div>
        {isLoading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500 shadow-sm">
            <Loader2 className="mb-2 h-8 w-8 animate-spin text-indigo-600" />
            <p className="text-sm">Loading divisions...</p>
          </div>
        ) : loadFailure ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-red-50/60 p-8 text-center shadow-sm">
            <AlertTriangle className="h-8 w-8 text-red-600" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                {loadFailure.status === 403
                  ? "Permission Required"
                  : loadFailure.status === 402
                    ? "Active Subscription Required"
                    : "Unable to Load Divisions"}
              </p>
              <p className="text-xs text-slate-600 max-w-md">{loadFailure.message}</p>
            </div>
            <div className="flex items-center gap-2">
              {(loadFailure.status === 402 ||
                loadFailure.code === "SUBSCRIPTION_EXPIRED" ||
                loadFailure.code === "SUBSCRIPTION_REQUIRED") && (
                <Link href="/admin/subscriptions">
                  <Button size="sm" variant="default">
                    View Subscriptions
                  </Button>
                </Link>
              )}
              <Button size="sm" variant="outline" onClick={fetchDivisions}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Retry
              </Button>
            </div>
          </div>
        ) : (
          <Table className="min-w-[1280px] table-fixed">
            <colgroup>
              <col style={{ width: "280px" }} />
              <col style={{ width: "150px" }} />
              <col style={{ width: "170px" }} />
              <col style={{ width: "120px" }} />
              <col style={{ width: "260px" }} />
              <col style={{ width: "300px" }} />
            </colgroup>
            <TableHeader className="bg-slate-50">
              <TableRow className="hover:bg-slate-50">
                  <TableHead>Division Name & Details</TableHead>
                  <TableHead>Code & Slug</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Linked Records</TableHead>
                  <TableHead className="whitespace-nowrap pr-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
                {divisions.length === 0 ? (
                  <TableEmpty
                    colSpan={6}
                    message="No divisions configured. Create your first educational division (e.g. School, College, or Academy) to get started."
                  />
                ) : visibleDivisions.length === 0 ? (
                  <TableEmpty
                    colSpan={6}
                    message={summaryFilter === "default"
                      ? "No default division is configured. Set a division as default to see it here."
                      : "No active divisions are available to display."}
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
                    const startsTypeGroup = summaryFilter === "types" && (
                      index === 0 || visibleDivisions[index - 1].type !== div.type
                    );

                    return (
                      <React.Fragment key={div.id}>
                        {startsTypeGroup && (
                          <TableRow className="bg-slate-50 hover:bg-slate-50">
                            <TableCell colSpan={6} className="py-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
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
                              title={`Brand Color: ${branding.brandColor || "Default"}`}
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="break-words font-semibold text-gray-900">{div.name}</span>
                                {div.isDefault && (
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-200 bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">
                                    <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                    Default
                                  </span>
                                )}
                              </div>
                              {div.description && (
                                <p className="break-words text-xs text-gray-500">{div.description}</p>
                              )}
                              {branding.tagline && (
                                <p className="break-words text-xs italic text-gray-400">"{branding.tagline}"</p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex min-w-0 flex-col items-start gap-1">
                            <span className="max-w-full whitespace-nowrap rounded bg-gray-100 px-1.5 py-0.5 font-mono text-xs font-bold text-gray-700">
                              {div.code}
                            </span>
                            <span className="max-w-full break-all font-mono text-xs text-gray-400">/{div.slug}</span>
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          <span className={`inline-flex max-w-full items-center gap-1.5 whitespace-normal break-words rounded-full border px-2.5 py-1 text-xs font-medium ${typeInfo.color}`}>
                            <IconComp className="h-3.5 w-3.5 shrink-0" />
                            {typeInfo.label}
                          </span>
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge
                            variant={div.status === "ACTIVE" ? "success" : div.status === "ARCHIVED" ? "destructive" : "secondary"}
                            className="whitespace-nowrap text-xs capitalize"
                          >
                            {div.status.toLowerCase()}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0 space-y-0.5 whitespace-normal break-words text-xs text-gray-600">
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
                        <TableCell className="pr-4 align-top">
                          <div className="flex flex-nowrap items-center justify-end gap-1.5">
                            {!div.isDefault && div.status === "ACTIVE" && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleSetDefault(div)}
                                title="Set as default division"
                                className="h-8 shrink-0 px-2 text-xs text-amber-600 hover:bg-amber-50 hover:text-amber-700"
                              >
                                <Star className="h-3.5 w-3.5 mr-1" />
                                Set Default
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleToggleStatus(div)}
                              title={div.status === "ACTIVE" ? "Deactivate division" : "Activate division"}
                                className={`h-8 shrink-0 px-2 text-xs ${div.status === "ACTIVE" ? "text-rose-600 hover:bg-rose-50 hover:text-rose-700" : "text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"}`}
                            >
                              {div.status === "ACTIVE" ? "Deactivate" : "Activate"}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenEditModal(div)}
                              title="Edit division"
                              className="h-8 w-8 shrink-0 p-0 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setDivisionToDelete(div);
                                setDeleteErrorMessage(null);
                                setDeleteModalOpen(true);
                              }}
                              title="Delete or Archive division"
                              className="h-8 w-8 shrink-0 p-0 text-red-600 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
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

      {/* Create / Edit Division Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingDivision ? "Edit Educational Division" : "Create Educational Division"}
        description={
          editingDivision
            ? "Update division details, academic type, and sub-branding."
            : "Register a new educational wing (e.g. School, College, or Academy) under this institution."
        }
        maxWidth="xl"
      >
        <form onSubmit={handleSaveDivision} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Division Name */}
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-semibold text-gray-700">Division Name *</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Apex High School Wing, Apex College of Technology"
                required
              />
            </div>

            {/* Division Code */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-700">Division Code</label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. SCH-01, ENG-01 (Auto-generated if empty)"
                className="font-mono"
              />
              <span className="text-[11px] text-gray-400">Unique alphanumeric code within your institution.</span>
            </div>

            {/* Division Slug */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-700">URL Slug</label>
              <Input
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                placeholder="e.g. apex-school, apex-engineering"
                className="font-mono text-xs"
              />
              <span className="text-[11px] text-gray-400">Used for deep-linking and division switcher routing.</span>
            </div>

            {/* Division Type */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-700">Educational Type *</label>
              <select
                value={type}
                onChange={(e) => {
                  const newType = e.target.value as DivisionType;
                  setType(newType);
                  if (newType === "COLLEGE") setTermSystem("SEMESTER");
                  else if (newType === "SCHOOL") setTermSystem("TERM");
                  else if (newType === "MONTESSORI") setTermSystem("MILESTONE");
                }}
                className="w-full h-10 px-3 rounded-md border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="MONTESSORI">Montessori / Early Childhood (Playgroup, Nursery, KG)</option>
                <option value="SCHOOL">K-10 School (Grades 1 through 10)</option>
                <option value="HIGHER_SECONDARY">Higher Secondary (+1/+2, PUC, Grades 11-12)</option>
                <option value="COLLEGE">Higher Education / College (UG, PG, Semesters)</option>
                <option value="ACADEMY">Vocational / Short-term Academy</option>
              </select>
            </div>

            {/* Status */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-700">Operational Status *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as DivisionStatus)}
                className="w-full h-10 px-3 rounded-md border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ACTIVE">ACTIVE — Accepting students & academic operations</option>
                <option value="INACTIVE">INACTIVE — Temporarily hidden from registration</option>
                <option value="ARCHIVED">ARCHIVED — Historical records preserved</option>
              </select>
            </div>

            {/* Default Division Checkbox */}
            <div className="md:col-span-2 flex items-center gap-2 pt-1 pb-1">
              <input
                type="checkbox"
                id="isDefault"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              <label htmlFor="isDefault" className="text-xs font-medium text-gray-700 cursor-pointer">
                Set as Default Division (Used as initial landing context for new staff and students)
              </label>
            </div>

            {/* Description */}
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-semibold text-gray-700">Description / Overview</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                placeholder="Optional summary of this educational division..."
                className="w-full p-2.5 rounded-md border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Sub-Branding & Academic Settings Section */}
          <div className="border-t border-gray-200 pt-4 mt-4">
            <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <Palette className="h-4 w-4 text-indigo-600" />
              Sub-Branding & Academic Configuration
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">Brand Color Accent</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="h-10 w-12 rounded border border-gray-300 cursor-pointer p-0.5"
                  />
                  <Input
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    placeholder="#2563eb"
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">Short Name / Monogram</label>
                <Input
                  value={shortName}
                  onChange={(e) => setShortName(e.target.value)}
                  placeholder="e.g. AHS, ACT, AMW"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">Affiliation / Board / University</label>
                <Input
                  value={boardOrUniversity}
                  onChange={(e) => setBoardOrUniversity(e.target.value)}
                  placeholder="e.g. CBSE, ICSE, VTU, State Board"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">Academic Term System</label>
                <select
                  value={termSystem}
                  onChange={(e) => setTermSystem(e.target.value)}
                  className="w-full h-10 px-3 rounded-md border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="SEMESTER">Semester System (College / Higher Ed)</option>
                  <option value="TERM">Term System: Term 1, Term 2, Term 3 (School)</option>
                  <option value="ANNUAL">Annual Academic Year</option>
                  <option value="MILESTONE">Developmental Milestones (Montessori)</option>
                </select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-semibold text-gray-700">Motto / Tagline</label>
                <Input
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="e.g. Nurturing Tomorrow's Leaders"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-semibold text-gray-700">Division Logo URL</label>
                <Input
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://example.com/branding/school-wing-logo.png"
                />
              </div>
            </div>
          </div>

          {/* Modal Actions */}
          <div className="flex justify-end gap-2 pt-4 border-t border-gray-200">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="bg-indigo-600 hover:bg-indigo-700 text-white min-w-[100px]"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin mx-auto" />
              ) : editingDivision ? (
                "Save Changes"
              ) : (
                "Create Division"
              )}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete / Archive Confirmation Modal */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setDivisionToDelete(null);
          setDeleteErrorMessage(null);
        }}
        title="Delete or Archive Division"
        maxWidth="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Are you sure you want to remove <strong>"{divisionToDelete?.name}"</strong>?
          </p>

          {deleteErrorMessage ? (
            <Alert variant="warning">
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span className="font-semibold text-xs">Safe Deletion Policy Triggered</span>
                </div>
                <p className="text-xs">{deleteErrorMessage}</p>
                <div className="pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleConfirmDelete(true)}
                    disabled={isSubmitting}
                    className="w-full bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100"
                  >
                    Archive Division Instead (Preserves Records)
                  </Button>
                </div>
              </div>
            </Alert>
          ) : (
            <p className="text-xs text-gray-500">
              Note: If this division contains active student enrolments, classes, or fee invoices,
              the system will automatically safeguard them and archive the division instead.
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-gray-100">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDeleteModalOpen(false);
                setDivisionToDelete(null);
                setDeleteErrorMessage(null);
              }}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleConfirmDelete(true)}
              disabled={isSubmitting || divisionToDelete?.status === "ARCHIVED"}
            >
              Archive Division
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => handleConfirmDelete(false)}
              disabled={isSubmitting}
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete Division"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
