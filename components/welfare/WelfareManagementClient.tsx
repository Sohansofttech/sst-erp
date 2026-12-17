"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  ShieldAlert,
  HeartPulse,
  MessageSquareHeart,
  Lock,
  Plus,
  RefreshCw,
  CheckCircle2,
  Eye,
  EyeOff,
} from "lucide-react";

interface WelfareStudentOption {
  id: string;
  fullName: string;
  rollNumber?: string | null;
  admissionNumber?: string | null;
  currentSection?: string | null;
  currentClass?: { name: string } | null;
  bloodGroup?: string | null;
  allergies?: string | null;
}

interface WelfareProps {
  mode: "admin" | "teacher";
  title?: string;
}

const SEVERITY_BADGES: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-700 border-red-200",
  HIGH: "bg-orange-100 text-orange-700 border-orange-200",
  MEDIUM: "bg-amber-100 text-amber-700 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

export function WelfareManagementClient({ mode, title }: WelfareProps) {
  const apiBase = mode === "admin" ? "/api/admin/welfare" : "/api/teacher/welfare";

  const [tab, setTab] = useState<"health" | "discipline">("health");
  const [scope, setScope] = useState<"all" | "homeroom">(mode === "teacher" ? "homeroom" : "all");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [healthIncidents, setHealthIncidents] = useState<any[]>([]);
  const [disciplineRecords, setDisciplineRecords] = useState<any[]>([]);
  const [students, setStudents] = useState<WelfareStudentOption[]>([]);
  const [viewerAccess, setViewerAccess] = useState<{
    canViewConfidential: boolean;
    canManageWelfare: boolean;
  }>({ canViewConfidential: false, canManageWelfare: false });
  const [summary, setSummary] = useState({
    openHealthCount: 0,
    criticalHealthCount: 0,
    openDisciplineCount: 0,
    followUpsDue: 0,
  });

  // Form states
  const [studentId, setStudentId] = useState("");
  const [categoryOrType, setCategoryOrType] = useState("INFIRMARY_VISIT");
  const [severity, setSeverity] = useState("LOW");
  const [recordTitle, setRecordTitle] = useState("");
  const [summaryText, setSummaryText] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [confidentialNotes, setConfidentialNotes] = useState("");
  const [counsellingNotes, setCounsellingNotes] = useState("");
  const [sharedWithParent, setSharedWithParent] = useState(false);
  const [parentVisibleSummary, setParentVisibleSummary] = useState("");
  const [followUpRequired, setFollowUpRequired] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const url = mode === "teacher" && scope === "homeroom" ? `${apiBase}?scope=homeroom` : apiBase;
      const res = await fetch(url, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Unable to load student welfare data.");
      }
      setHealthIncidents(json.data.healthIncidents || []);
      setDisciplineRecords(json.data.disciplineRecords || []);
      setStudents(json.data.students || []);
      setViewerAccess(
        json.data.viewerAccess || { canViewConfidential: false, canManageWelfare: false }
      );
      setSummary(
        json.data.summary || {
          openHealthCount: 0,
          criticalHealthCount: 0,
          openDisciplineCount: 0,
          followUpsDue: 0,
        }
      );
    } catch (err: any) {
      setError(err.message || "Failed to load welfare data.");
    } finally {
      setLoading(false);
    }
  }, [apiBase, mode, scope]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setCategoryOrType(tab === "health" ? "INFIRMARY_VISIT" : "COUNSELLING");
  }, [tab]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !summaryText.trim()) {
      setError("Please select a student and enter a summary.");
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      setSuccessMsg(null);

      const payload =
        tab === "health"
          ? {
              recordKind: "HEALTH",
              studentId,
              category: categoryOrType,
              severity,
              summary: summaryText,
              actionTaken: actionTaken || undefined,
              ...(mode === "admin" && confidentialNotes ? { confidentialNotes } : {}),
              sharedWithParent,
              parentVisibleSummary: sharedWithParent ? parentVisibleSummary || summaryText : undefined,
              followUpRequired,
            }
          : {
              recordKind: "DISCIPLINE",
              studentId,
              recordType: categoryOrType,
              severity,
              title: recordTitle || `${categoryOrType} Note`,
              summary: summaryText,
              actionTaken: actionTaken || undefined,
              ...(mode === "admin" && counsellingNotes ? { counsellingNotes } : {}),
              ...(mode === "admin" && confidentialNotes ? { confidentialNotes } : {}),
              sharedWithParent,
              parentVisibleSummary: sharedWithParent ? parentVisibleSummary || summaryText : undefined,
              followUpRequired,
            };

      const res = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save welfare record.");
      }

      setRecordTitle("");
      setSummaryText("");
      setActionTaken("");
      setConfidentialNotes("");
      setCounsellingNotes("");
      setSharedWithParent(false);
      setParentVisibleSummary("");
      setFollowUpRequired(false);
      setSuccessMsg("Welfare record logged securely.");
      await loadData();
    } catch (err: any) {
      setError(err.message || "Failed to save welfare record.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminUpdate = async (
    kind: "HEALTH" | "DISCIPLINE",
    id: string,
    patch: { status?: string; sharedWithParent?: boolean }
  ) => {
    if (mode !== "admin") return;
    try {
      setError(null);
      const res = await fetch("/api/admin/welfare", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update record.");
      }
      await loadData();
    } catch (err: any) {
      setError(err.message || "Update failed.");
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#1E293B] flex items-center gap-2">
            <ShieldAlert className="w-6 h-6 text-[#16466C]" />
            <span>{title || "Student Welfare, Health & Counselling"}</span>
          </h1>
          <p className="text-xs text-[#64748B] mt-1 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#16466C]" />
            <span>
              {viewerAccess.canViewConfidential
                ? "Restricted Welfare View enabled — confidential medical & counselling notes are visible and audit-logged."
                : "Class-Teacher Privacy Mode — confidential medical & safeguarding notes remain masked to unauthorized roles and parents unless explicitly shared."}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {mode === "teacher" && (
            <div className="flex rounded-md border border-[#E2E8F0] overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => setScope("homeroom")}
                className={`px-3 py-1.5 text-xs font-medium ${
                  scope === "homeroom" ? "bg-[#16466C] text-white" : "text-[#475569]"
                }`}
              >
                Homeroom Section
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`px-3 py-1.5 text-xs font-medium ${
                  scope === "all" ? "bg-[#16466C] text-white" : "text-[#475569]"
                }`}
              >
                School Referrals
              </button>
            </div>
          )}
          <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-[#64748B]">Open Health Cases</p>
            <p className="text-2xl font-bold text-[#1E293B] mt-1">{summary.openHealthCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-[#64748B]">High / Critical Health</p>
            <p className="text-2xl font-bold text-red-600 mt-1">{summary.criticalHealthCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-[#64748B]">Open Discipline / Counselling</p>
            <p className="text-2xl font-bold text-[#16466C] mt-1">{summary.openDisciplineCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-[#64748B]">Follow-Ups Due</p>
            <p className="text-2xl font-bold text-[#F5A000] mt-1">{summary.followUpsDue}</p>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-[#E2E8F0] pb-2">
        <Button
          type="button"
          variant={tab === "health" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("health")}
        >
          <HeartPulse className="w-4 h-4 mr-1.5" />
          Health & Infirmary ({healthIncidents.length})
        </Button>
        <Button
          type="button"
          variant={tab === "discipline" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("discipline")}
        >
          <MessageSquareHeart className="w-4 h-4 mr-1.5" />
          Discipline & Counselling ({disciplineRecords.length})
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Log Entry Form */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#16466C]" />
              <span>
                {tab === "health"
                  ? "Log Health / Infirmary Incident"
                  : "Log Discipline / Counselling Record"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <Label className="text-xs">Student *</Label>
                <select
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#CBD5E1] px-2.5 py-2 text-xs bg-white"
                  required
                >
                  <option value="">Select student...</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                      {s.currentClass?.name ? ` (${s.currentClass.name}-${s.currentSection || "A"})` : ""}
                      {s.allergies ? ` [Allergy: ${s.allergies}]` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">
                    {tab === "health" ? "Category" : "Record Type"}
                  </Label>
                  <select
                    value={categoryOrType}
                    onChange={(e) => setCategoryOrType(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#CBD5E1] px-2 py-2 text-xs bg-white"
                  >
                    {tab === "health" ? (
                      <>
                        <option value="INFIRMARY_VISIT">Infirmary Visit</option>
                        <option value="INJURY">Minor/Sports Injury</option>
                        <option value="ALLERGY_ALERT">Allergy Alert</option>
                        <option value="CHRONIC_CARE">Chronic Care</option>
                        <option value="MEDICATION">Medication Administered</option>
                        <option value="MENTAL_WELLBEING">Mental Wellbeing</option>
                        <option value="OTHER">Other</option>
                      </>
                    ) : (
                      <>
                        <option value="COUNSELLING">Counselling</option>
                        <option value="DISCIPLINARY">Disciplinary Incident</option>
                        <option value="BEHAVIOURAL_SUPPORT">Behavioural Support</option>
                        <option value="SAFEGUARDING">Safeguarding Referral</option>
                        <option value="POSITIVE_RECOGNITION">Positive Recognition</option>
                      </>
                    )}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Severity</Label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#CBD5E1] px-2 py-2 text-xs bg-white"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                </div>
              </div>

              {tab === "discipline" && (
                <div>
                  <Label className="text-xs">Title *</Label>
                  <Input
                    value={recordTitle}
                    onChange={(e) => setRecordTitle(e.target.value)}
                    placeholder="Brief case title"
                    className="mt-1 h-8 text-xs"
                    required
                  />
                </div>
              )}

              <div>
                <Label className="text-xs">Observation Summary *</Label>
                <textarea
                  value={summaryText}
                  onChange={(e) => setSummaryText(e.target.value)}
                  rows={3}
                  placeholder="Describe incident / observation..."
                  className="mt-1 w-full rounded-md border border-[#CBD5E1] p-2 text-xs"
                  required
                />
              </div>

              <div>
                <Label className="text-xs">Immediate Action Taken</Label>
                <Input
                  value={actionTaken}
                  onChange={(e) => setActionTaken(e.target.value)}
                  placeholder="First aid, parent call, referral..."
                  className="mt-1 h-8 text-xs"
                />
              </div>

              {mode === "admin" && viewerAccess.canManageWelfare && (
                <>
                  {tab === "discipline" && (
                    <div>
                      <Label className="text-xs flex items-center gap-1">
                        <Lock className="w-3 h-3 text-red-600" />
                        <span>Confidential Counselling Notes (Welfare Role Only)</span>
                      </Label>
                      <textarea
                        value={counsellingNotes}
                        onChange={(e) => setCounsellingNotes(e.target.value)}
                        rows={2}
                        placeholder="Strictly hidden from general staff & parents..."
                        className="mt-1 w-full rounded-md border border-red-200 bg-red-50/40 p-2 text-xs"
                      />
                    </div>
                  )}
                  <div>
                    <Label className="text-xs flex items-center gap-1">
                      <Lock className="w-3 h-3 text-red-600" />
                      <span>Restricted Medical / Safeguarding Notes</span>
                    </Label>
                    <textarea
                      value={confidentialNotes}
                      onChange={(e) => setConfidentialNotes(e.target.value)}
                      rows={2}
                      placeholder="Never exposed to parents or unauthorized roles..."
                      className="mt-1 w-full rounded-md border border-red-200 bg-red-50/40 p-2 text-xs"
                    />
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="flex items-center gap-1.5 text-xs text-[#334155]">
                  <input
                    type="checkbox"
                    checked={followUpRequired}
                    onChange={(e) => setFollowUpRequired(e.target.checked)}
                  />
                  Follow-up required
                </label>
                <label className="flex items-center gap-1.5 text-xs text-[#334155]">
                  <input
                    type="checkbox"
                    checked={sharedWithParent}
                    onChange={(e) => setSharedWithParent(e.target.checked)}
                  />
                  Share summary with Parent
                </label>
              </div>

              {sharedWithParent && (
                <div>
                  <Label className="text-xs">Parent-Safe Summary (shown in Parent Portal)</Label>
                  <Input
                    value={parentVisibleSummary}
                    onChange={(e) => setParentVisibleSummary(e.target.value)}
                    placeholder="Leave blank to share non-confidential summary"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              )}

              <Button type="submit" disabled={submitting} className="w-full h-9 text-xs">
                {submitting ? "Saving..." : "Save Welfare Record"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Records List */}
        <Card className="lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold">
              {tab === "health" ? "Recent Health & Infirmary Logs" : "Recent Discipline & Counselling Cases"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading ? (
              <p className="text-xs text-[#64748B] py-6 text-center">Loading records...</p>
            ) : (tab === "health" ? healthIncidents : disciplineRecords).length === 0 ? (
              <p className="text-xs text-[#64748B] py-8 text-center">
                No {tab === "health" ? "health incidents" : "discipline or counselling records"} recorded yet.
              </p>
            ) : (
              (tab === "health" ? healthIncidents : disciplineRecords).map((rec: any) => (
                <div
                  key={rec.id}
                  className="rounded-lg border border-[#E2E8F0] p-3.5 bg-white space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[#1E293B]">
                          {rec.student?.fullName || "Student"}
                        </span>
                        {rec.student?.currentClass?.name && (
                          <Badge variant="outline" className="text-[10px]">
                            {rec.student.currentClass.name}-{rec.student.currentSection || "A"}
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${SEVERITY_BADGES[rec.severity] || ""}`}
                        >
                          {rec.severity}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {rec.category || rec.recordType}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${
                            rec.status === "RESOLVED"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {rec.status}
                        </Badge>
                      </div>
                      {rec.title && (
                        <p className="text-xs font-semibold text-[#16466C] mt-1">{rec.title}</p>
                      )}
                    </div>
                    <span className="text-[11px] text-[#64748B]">
                      {new Date(rec.incidentDate).toLocaleDateString()}
                    </span>
                  </div>

                  <p className="text-xs text-[#334155]">{rec.summary}</p>
                  {rec.actionTaken && (
                    <p className="text-[11px] text-[#475569]">
                      <span className="font-semibold">Action:</span> {rec.actionTaken}
                    </p>
                  )}

                  {viewerAccess.canViewConfidential &&
                    (rec.confidentialNotes || rec.counsellingNotes) && (
                      <div className="rounded bg-red-50/70 border border-red-200 p-2 text-[11px] text-red-900 space-y-1">
                        <div className="font-semibold flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Restricted Confidential Notes
                        </div>
                        {rec.counsellingNotes && <p>Counselling: {rec.counsellingNotes}</p>}
                        {rec.confidentialNotes && <p>Notes: {rec.confidentialNotes}</p>}
                      </div>
                    )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#F1F5F9]">
                    <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                      {rec.sharedWithParent ? (
                        <span className="text-emerald-700 flex items-center gap-1">
                          <Eye className="w-3 h-3" /> Shared with parent
                        </span>
                      ) : (
                        <span className="text-slate-500 flex items-center gap-1">
                          <EyeOff className="w-3 h-3" /> Internal only (hidden from parent)
                        </span>
                      )}
                      {rec.recordedByName || rec.reportedByName ? (
                        <span>• Logged by {rec.recordedByName || rec.reportedByName}</span>
                      ) : null}
                    </div>

                    {mode === "admin" && viewerAccess.canManageWelfare && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 text-[10px] px-2"
                          onClick={() =>
                            handleAdminUpdate(tab === "health" ? "HEALTH" : "DISCIPLINE", rec.id, {
                              sharedWithParent: !rec.sharedWithParent,
                            })
                          }
                        >
                          {rec.sharedWithParent ? "Unshare Parent" : "Share with Parent"}
                        </Button>
                        {rec.status !== "RESOLVED" && (
                          <Button
                            type="button"
                            size="sm"
                            className="h-6 text-[10px] px-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                            onClick={() =>
                              handleAdminUpdate(
                                tab === "health" ? "HEALTH" : "DISCIPLINE",
                                rec.id,
                                { status: "RESOLVED" }
                              )
                            }
                          >
                            Mark Resolved
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
