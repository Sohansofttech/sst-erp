"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/shared/Modal";
import { FormInput } from "@/components/shared/FormInput";
import { clearClientSessionCache } from "@/lib/auth/client-session";
import {
  ALLOWED_BLOOD_GROUPS,
  buildStudentCurrentValues,
  type ProfileCorrectionFieldKey,
} from "@/lib/student/profile-correction";
import {
  User,
  GraduationCap,
  Mail,
  Users,
  BookOpen,
  Award,
  Edit3,
  ChevronsLeft,
  CheckCircle2,
  Clock,
  ShieldAlert,
  FileText,
  Camera,
  LoaderCircle,
} from "lucide-react";

type ProfileTab =
  | "personal"
  | "admission"
  | "contact"
  | "parents"
  | "education"
  | "qualifying";

function InfoRow({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-baseline gap-2.5 py-2 border-b border-slate-100 last:border-b-0 text-xs">
      <span className="text-right font-medium text-[#64748B] shrink-0">{label} :</span>
      <span className="font-semibold text-[#1E293B] break-all sm:break-words min-w-0">{value || "—"}</span>
    </div>
  );
}

export default function StudentProfilePage() {
  const [student, setStudent] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [departments, setDepartments] = useState<
    Array<{ id: string; name: string; code?: string | null }>
  >([]);
  const [lockedFields, setLockedFields] = useState<{
    proposedPhone: boolean;
    proposedEmail: boolean;
    proposedFatherPhone: boolean;
    proposedFatherEmail: boolean;
    proposedMotherPhone: boolean;
    proposedMotherEmail: boolean;
  }>({
    proposedPhone: false,
    proposedEmail: false,
    proposedFatherPhone: false,
    proposedFatherEmail: false,
    proposedMotherPhone: false,
    proposedMotherEmail: false,
  });
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ProfileTab>("personal");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Correction form state
  const [correctionForm, setCorrectionForm] = useState<
    Partial<Record<ProfileCorrectionFieldKey, string>>
  >({});
  const [reason, setReason] = useState("");
  const [supportingFile, setSupportingFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const isPhoneLocked = lockedFields.proposedPhone;
  const isEmailLocked = lockedFields.proposedEmail;
  const isFatherPhoneLocked = lockedFields.proposedFatherPhone;
  const isFatherEmailLocked = lockedFields.proposedFatherEmail;
  const isMotherPhoneLocked = lockedFields.proposedMotherPhone;
  const isMotherEmailLocked = lockedFields.proposedMotherEmail;

  const updateCorrectionField = (key: ProfileCorrectionFieldKey, value: string) => {
    if (key === "proposedPhone" && isPhoneLocked) return;
    if (key === "proposedEmail" && isEmailLocked) return;
    if (key === "proposedFatherPhone" && isFatherPhoneLocked) return;
    if (key === "proposedFatherEmail" && isFatherEmailLocked) return;
    if (key === "proposedMotherPhone" && isMotherPhoneLocked) return;
    if (key === "proposedMotherEmail" && isMotherEmailLocked) return;
    setCorrectionForm((prev) => ({ ...prev, [key]: value }));
    if (formError) setFormError(null);
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      const [profileRes, requestsRes] = await Promise.all([
        fetch("/api/student/profile", { credentials: "include", cache: "no-store" }).then((r) => r.json()),
        fetch("/api/student/profile/requests", { credentials: "include", cache: "no-store" }).then((r) => r.json()),
      ]);

      if (profileRes.success) setStudent(profileRes.data);
      if (requestsRes.success) {
        setRequests(requestsRes.data);
        setDepartments(Array.isArray(requestsRes.departments) ? requestsRes.departments : []);
        if (requestsRes.lockedFields) {
          setLockedFields({
            proposedPhone: Boolean(requestsRes.lockedFields.proposedPhone),
            proposedEmail: Boolean(requestsRes.lockedFields.proposedEmail),
            proposedFatherPhone: Boolean(requestsRes.lockedFields.proposedFatherPhone),
            proposedFatherEmail: Boolean(requestsRes.lockedFields.proposedFatherEmail),
            proposedMotherPhone: Boolean(requestsRes.lockedFields.proposedMotherPhone),
            proposedMotherEmail: Boolean(requestsRes.lockedFields.proposedMotherEmail),
          });
        } else if (Array.isArray(requestsRes.data)) {
          const hasApprovedKey = (key: string) =>
            requestsRes.data.some(
              (r: any) =>
                r.status === "APPROVED" &&
                Array.isArray(r.summary?.changes) &&
                r.summary.changes.some((c: any) => c.key === key),
            );
          setLockedFields({
            proposedPhone: hasApprovedKey("proposedPhone"),
            proposedEmail: hasApprovedKey("proposedEmail"),
            proposedFatherPhone: hasApprovedKey("proposedFatherPhone"),
            proposedFatherEmail: hasApprovedKey("proposedFatherEmail"),
            proposedMotherPhone: hasApprovedKey("proposedMotherPhone"),
            proposedMotherEmail: hasApprovedKey("proposedMotherEmail"),
          });
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const handleChildChanged = () => {
      fetchData();
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !student?.id) return;

    setPhotoUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("studentId", student.id);

      const res = await fetch("/api/student/profile/photo", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to upload photo.");
        return;
      }
      setStudent((prev: any) => ({
        ...prev,
        user: { ...(prev?.user || {}), avatarUrl: json.data.avatarUrl },
      }));
      clearClientSessionCache();
      window.dispatchEvent(
        new CustomEvent("studentAvatarUpdated", {
          detail: { avatarUrl: json.data.avatarUrl },
        }),
      );
      toast.success("Student photo updated.");
    } catch {
      toast.error("Failed to upload photo.");
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedDetails: Record<string, string> = {};
    for (const [k, v] of Object.entries(correctionForm)) {
      if (typeof v === "string" && v.trim()) {
        trimmedDetails[k] = v.trim();
      }
    }

    if (Object.keys(trimmedDetails).length === 0) {
      setFormError("Please fill at least one field you want to correct.");
      return;
    }

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setFormError("Please enter a reason for correction (at least 3 characters).");
      return;
    }

    setSubmitting(true);
    setMessage(null);

    try {
      const detailsPayload = {
        ...trimmedDetails,
        reason: trimmedReason,
      };

      let res: Response;
      if (supportingFile) {
        const formData = new FormData();
        formData.append("title", "Student Profile Correction Request");
        formData.append("details", JSON.stringify(detailsPayload));
        formData.append("file", supportingFile);
        res = await fetch("/api/student/profile/requests", {
          method: "POST",
          credentials: "include",
          body: formData,
        });
      } else {
        res = await fetch("/api/student/profile/requests", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "Student Profile Correction Request",
            details: detailsPayload,
          }),
        });
      }

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success("Correction request submitted for administrative approval.");
        setMessage("Correction request submitted for administrative approval.");
        setIsModalOpen(false);
        setCorrectionForm({});
        setReason("");
        setSupportingFile(null);
        setFormError(null);
        fetchData();
      } else {
        const errMsg = json.error || "Failed to submit correction request.";
        setFormError(errMsg);
        toast.error(errMsg);
      }
    } catch {
      setFormError("Failed to submit request.");
      toast.error("Failed to submit request.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseCorrectionModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const currentProfileValues = useMemo(
    () => buildStudentCurrentValues(student),
    [student],
  );

  const guardianLinks: any[] = useMemo(
    () => (Array.isArray(student?.guardianLinks) ? student.guardianLinks : []),
    [student],
  );
  const fatherLink = guardianLinks.find(
    (g) => String(g.relationship || "").toUpperCase() === "FATHER",
  );
  const motherLink = guardianLinks.find(
    (g) => String(g.relationship || "").toUpperCase() === "MOTHER",
  );
  const otherGuardians = guardianLinks.filter(
    (g) => !["FATHER", "MOTHER"].includes(String(g.relationship || "").toUpperCase()),
  );

  const documents: any[] = Array.isArray(student?.documents) ? student.documents : [];
  const educationDocs = documents.filter((d) =>
    /10|12|puc|sslc|diploma|degree|mark|education|transcript|tc/i.test(
      `${d.title || ""} ${d.documentType || ""} ${d.category || ""}`,
    ),
  );
  const qualifyingDocs = documents.filter((d) =>
    /cet|jee|neet|comedk|gate|cat|qualify|entrance|rank/i.test(
      `${d.title || ""} ${d.documentType || ""} ${d.category || ""}`,
    ),
  );

  const enrollments: any[] = Array.isArray(student?.enrollments) ? student.enrollments : [];
  const currentEnrollment = enrollments[0];
  const courseName =
    student?.currentCourse?.name ||
    currentEnrollment?.course?.name ||
    student?.currentClass?.name ||
    "Academic Program";
  const academicYearName =
    student?.currentAcademicYear?.name ||
    currentEnrollment?.academicYear?.name ||
    "—";
  const dobValue = student?.dob || student?.dateOfBirth;
  const formattedDob = dobValue
    ? new Date(dobValue).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : "—";
  const studentEmail =
    student?.institutionalEmail || student?.email || student?.user?.email || "—";
  const displayName =
    student?.fullName ||
    [student?.firstName, student?.lastName].filter(Boolean).join(" ") ||
    "Student";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0])
    .join("")
    .toUpperCase();

  const tabs: Array<{
    id: ProfileTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: "personal", label: "Personal", icon: User },
    { id: "admission", label: "Admission", icon: GraduationCap },
    { id: "contact", label: "Contact", icon: Mail },
    { id: "parents", label: "Parents", icon: Users },
    {
      id: "education",
      label: "Education Qualification",
      icon: BookOpen,
      count: educationDocs.length,
    },
    {
      id: "qualifying",
      label: "Qualifying Exam",
      icon: Award,
      count: qualifyingDocs.length,
    },
  ];

  return (
    <PortalLayout portalType="STUDENT">
      {loading ? (
        <div className="space-y-4 animate-pulse">
          <div className="h-12 bg-white rounded-xl border border-slate-200" />
          <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-6">
            <div className="h-96 bg-white rounded-xl border border-slate-200" />
            <div className="h-96 bg-white rounded-xl border border-slate-200" />
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Top Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h1 className="text-xl font-bold text-[#1E293B]">Profile</h1>
              <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B] truncate">
                {displayName}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                style={{ backgroundColor: "#F5A000", color: "#FFFFFF" }}
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => setIsModalOpen(true)}
              >
                Edit Profile
              </Button>
              <Button asChild variant="navy" size="sm">
                <Link href="/student/dashboard">
                  <ChevronsLeft className="w-3.5 h-3.5" />
                  <span>Back To Dashboard</span>
                </Link>
              </Button>
            </div>
          </div>

          {message && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              {message}
            </div>
          )}

          {/* Main 2-Column Profile Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-6 items-start">
            {/* Left Summary Card */}
            <aside className="rounded-xl border border-[#E2E8F0] bg-white shadow-xs p-5">
              <div className="flex flex-col items-center text-center">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handlePhotoUpload}
                  className="hidden"
                  aria-label="Upload student photo"
                />
                <div className="relative group">
                  {student?.user?.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={student.user.avatarUrl}
                      alt={displayName}
                      className="w-28 h-28 rounded-2xl object-cover border border-slate-200 shadow-sm"
                    />
                  ) : (
                    <div className="w-28 h-28 rounded-2xl bg-gradient-to-br from-[#123B5A] to-[#1E5682] text-white flex items-center justify-center text-2xl font-bold shadow-sm">
                      {initials}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={photoUploading}
                    onClick={() => photoInputRef.current?.click()}
                    title={student?.user?.avatarUrl ? "Change Student Photo" : "Upload Student Photo"}
                    aria-label={student?.user?.avatarUrl ? "Change Student Photo" : "Upload Student Photo"}
                    className="sst-btn-glass absolute -bottom-2 -right-2 h-8 w-8 rounded-full border border-slate-200/90 text-[#123B5A] flex items-center justify-center shadow-sm hover:-translate-y-0.5 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {photoUploading ? (
                      <LoaderCircle className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <h2 className="mt-3 text-base font-bold text-[#0284C7] uppercase tracking-tight">
                  {displayName}
                </h2>
                <div className="mt-1.5">
                  <Badge variant="success" size="sm">
                    {student?.status || "ACTIVE"}
                  </Badge>
                </div>

                <p className="mt-2.5 text-xs font-medium text-[#475569]">
                  {courseName}
                  {student?.currentSemester ? ` (Semester ${student.currentSemester})` : ""}
                </p>
                <p className="mt-1 text-xs font-bold text-[#1E293B]">
                  {student?.rollNumber || "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-[#64748B]">
                  {student?.currentClass?.name ? `${student.currentClass.name} · ` : ""}
                  Sec {student?.currentSectionRel?.name || student?.currentSection || "A"}
                  {student?.batch ? ` | ${student.batch}` : ""}
                </p>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 space-y-2 text-[11px]">
                <div className="flex gap-2">
                  <span className="text-[#64748B] font-medium shrink-0">DOB :</span>
                  <span className="font-semibold text-[#1E293B]">{formattedDob}</span>
                </div>
                <div className="flex gap-2">
                  <span className="text-[#64748B] font-medium shrink-0">Student :</span>
                  <span className="font-semibold text-[#1E293B]">
                    {student?.phone || student?.user?.phone || "—"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="text-[#64748B] font-medium shrink-0">Father :</span>
                  <span className="font-semibold text-[#1E293B] break-words">
                    {fatherLink?.guardianAccount
                      ? `${fatherLink.guardianAccount.fullName} | ${fatherLink.guardianAccount.phone || "—"}`
                      : "—"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="text-[#64748B] font-medium shrink-0">Mother :</span>
                  <span className="font-semibold text-[#1E293B] break-words">
                    {motherLink?.guardianAccount
                      ? `${motherLink.guardianAccount.fullName} | ${motherLink.guardianAccount.phone || "—"}`
                      : "—"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="text-[#64748B] font-medium shrink-0">Email :</span>
                  <span className="font-semibold text-[#1E293B] break-all">
                    {studentEmail}
                  </span>
                </div>
              </div>
            </aside>

            {/* Right Tabbed Details Card */}
            <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden">
              {/* Underline Navigation Tabs */}
              <div
                role="tablist"
                aria-label="Student Profile Sections"
                className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 px-4 pt-2 bg-slate-50/50"
              >
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={`sst-btn-glass-ghost inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 rounded-t-full transition-all cursor-pointer ${
                        isActive
                          ? "border-[#0EA5E9] text-[#0284C7] bg-white/90"
                          : "border-transparent text-[#64748B] hover:text-[#1E293B] hover:bg-white/60"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                      {typeof tab.count === "number" && (
                        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#0EA5E9] text-white text-[10px] font-bold">
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              <div className="p-6 space-y-6">
                {activeTab === "personal" && (
                  <>
                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Personal Information
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        <div>
                          <InfoRow label="Student Name" value={displayName} />
                          <InfoRow label="Gender" value={student?.gender || "—"} />
                          <InfoRow label="Date of Birth" value={formattedDob} />
                          <InfoRow label="Roll Number" value={student?.rollNumber || "—"} />
                          <InfoRow label="Category" value={student?.category || "—"} />
                        </div>
                        <div>
                          <InfoRow label="Blood Group" value={student?.bloodGroup || "—"} />
                          <InfoRow label="Admission Number" value={student?.admissionNumber || "—"} />
                          <InfoRow label="Student Unique ID" value={student?.studentUniqueId || "—"} />
                          <InfoRow label="Institutional Email" value={studentEmail} />
                          <InfoRow
                            label="Academic Year"
                            value={academicYearName}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Profile Correction Requests
                      </h3>

                      {requests.length === 0 ? (
                        <p className="text-xs text-[#64748B] py-2">
                          No profile correction requests submitted.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {requests.map((req: any) => {
                            const changes = Array.isArray(req.summary?.changes)
                              ? req.summary.changes
                              : [];
                            return (
                              <div
                                key={req.id}
                                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2 text-xs"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {req.status === "APPROVED" ? (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    ) : req.status === "REJECTED" ? (
                                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                                    ) : (
                                      <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                                    )}
                                    <div className="min-w-0">
                                      <p className="font-semibold text-[#1E293B] truncate">
                                        {req.title}
                                      </p>
                                      <p className="text-[11px] text-[#64748B]">
                                        Submitted{" "}
                                        {new Date(req.createdAt).toLocaleDateString("en-IN")}
                                        {req.reviewedAt
                                          ? ` • Reviewed ${new Date(req.reviewedAt).toLocaleDateString("en-IN")}`
                                          : ""}
                                      </p>
                                    </div>
                                  </div>
                                  <Badge
                                    variant={
                                      req.status === "APPROVED"
                                        ? "success"
                                        : req.status === "REJECTED"
                                          ? "error"
                                          : "warning"
                                    }
                                    size="sm"
                                  >
                                    {req.status}
                                  </Badge>
                                </div>

                                {changes.length > 0 && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-200/70">
                                    {changes.map((c: any) => (
                                      <div
                                        key={c.key}
                                        className="text-[11px] text-[#334155] bg-white rounded-lg px-2.5 py-1.5 border border-slate-100"
                                      >
                                        <span className="font-semibold text-[#123B5A]">
                                          {c.label}:
                                        </span>{" "}
                                        <span className="text-[#64748B]">{c.currentValue}</span> →{" "}
                                        <span className="font-semibold text-[#0284C7]">
                                          {c.requestedValue}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {req.summary?.reason && (
                                  <p className="text-[11px] text-[#475569]">
                                    <span className="font-semibold">Reason:</span>{" "}
                                    {req.summary.reason}
                                  </p>
                                )}

                                {req.adminRemarks && (
                                  <p className="text-[11px] text-[#123B5A] bg-blue-50/70 border border-blue-100 rounded-lg px-2.5 py-1.5">
                                    <span className="font-semibold">Admin Remarks:</span>{" "}
                                    {req.adminRemarks}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {activeTab === "admission" && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Admission Information
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        <div>
                          <InfoRow
                            label="Institute - Program"
                            value={`${student?.institution?.name || "Institution"} - ${courseName}`}
                          />
                          <InfoRow label="Admission Number" value={student?.admissionNumber || "—"} />
                          <InfoRow
                            label="Current Semester"
                            value={`Semester ${student?.currentSemester || 1}`}
                          />
                          <InfoRow label="Academic Year" value={academicYearName} />
                        </div>
                        <div>
                          <InfoRow
                            label="Date of Admission"
                            value={
                              student?.admissionDate
                                ? new Date(student.admissionDate).toLocaleDateString("en-IN")
                                : "—"
                            }
                          />
                          <InfoRow
                            label="Department"
                            value={student?.currentDepartment?.name || "—"}
                          />
                          <InfoRow
                            label="Class & Section"
                            value={`${student?.currentClass?.name || "—"} / Sec ${student?.currentSectionRel?.name || student?.currentSection || "A"}`}
                          />
                          <InfoRow label="Status" value={student?.status || "ACTIVE"} />
                        </div>
                      </div>
                    </div>

                    {enrollments.length > 0 && (
                      <div>
                        <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                          Academic Enrollment History
                        </h3>
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-slate-50 text-[#64748B]">
                              <tr>
                                <th className="px-3 py-2 font-semibold">Academic Year</th>
                                <th className="px-3 py-2 font-semibold">Course / Program</th>
                                <th className="px-3 py-2 font-semibold">Semester</th>
                                <th className="px-3 py-2 font-semibold">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {enrollments.map((enr: any) => (
                                <tr key={enr.id}>
                                  <td className="px-3 py-2 font-medium">
                                    {enr.academicYear?.name || "—"}
                                  </td>
                                  <td className="px-3 py-2">{enr.course?.name || "—"}</td>
                                  <td className="px-3 py-2">Semester {enr.semester || 1}</td>
                                  <td className="px-3 py-2">{enr.status || "ACTIVE"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "contact" && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Contact Information
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        <div>
                          <InfoRow
                            label="Mobile"
                            value={student?.phone || student?.user?.phone || "—"}
                          />
                          <InfoRow label="Email" value={studentEmail} />
                        </div>
                        <div>
                          <InfoRow
                            label="Emergency Contact"
                            value={student?.emergencyContact || "—"}
                          />
                          <InfoRow
                            label="Emergency Phone"
                            value={student?.emergencyPhone || "—"}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Residential Address
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        <div>
                          <InfoRow label="Address Line" value={student?.addressLine || "—"} />
                          <InfoRow label="City / Town" value={student?.city || "—"} />
                        </div>
                        <div>
                          <InfoRow label="State" value={student?.state || "—"} />
                          <InfoRow
                            label="Pincode"
                            value={student?.pincode || student?.postalCode || "—"}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Institution Contact
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                        <div>
                          <InfoRow
                            label="Institution"
                            value={student?.institution?.name || "—"}
                          />
                          <InfoRow
                            label="Institution Code"
                            value={student?.institution?.code || "—"}
                          />
                        </div>
                        <div>
                          <InfoRow
                            label="Campus Address"
                            value={
                              [
                                student?.institution?.address,
                                student?.institution?.city,
                                student?.institution?.state,
                              ]
                                .filter(Boolean)
                                .join(", ") || "—"
                            }
                          />
                          <InfoRow
                            label="Official Email"
                            value={student?.institution?.email || "—"}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === "parents" && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Father Information
                      </h3>
                      {fatherLink?.guardianAccount ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                          <div>
                            <InfoRow label="Father Name" value={fatherLink.guardianAccount.fullName} />
                            <InfoRow label="Mobile" value={fatherLink.guardianAccount.phone || "—"} />
                            <InfoRow
                              label="Email"
                              value={fatherLink.guardianAccount.user?.email || "—"}
                            />
                          </div>
                          <div>
                            <InfoRow
                              label="Occupation"
                              value={fatherLink.guardianAccount.occupation || "—"}
                            />
                            <InfoRow
                              label="Address"
                              value={fatherLink.guardianAccount.address || "—"}
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[#64748B]">No father record linked.</p>
                      )}
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Mother Information
                      </h3>
                      {motherLink?.guardianAccount ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                          <div>
                            <InfoRow label="Mother Name" value={motherLink.guardianAccount.fullName} />
                            <InfoRow label="Mobile" value={motherLink.guardianAccount.phone || "—"} />
                            <InfoRow
                              label="Email"
                              value={motherLink.guardianAccount.user?.email || "—"}
                            />
                          </div>
                          <div>
                            <InfoRow
                              label="Occupation"
                              value={motherLink.guardianAccount.occupation || "—"}
                            />
                            <InfoRow
                              label="Address"
                              value={motherLink.guardianAccount.address || "—"}
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[#64748B]">No mother record linked.</p>
                      )}
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-3">
                        Guardian Information
                      </h3>
                      {otherGuardians.length > 0 ? (
                        <div className="space-y-4">
                          {otherGuardians.map((g: any) => (
                            <div
                              key={g.id}
                              className="grid grid-cols-1 md:grid-cols-2 gap-x-8 rounded-lg border border-slate-100 p-3 bg-slate-50/50"
                            >
                              <div>
                                <InfoRow label="Relation" value={g.relationship || "Guardian"} />
                                <InfoRow
                                  label="Guardian Name"
                                  value={g.guardianAccount?.fullName || "—"}
                                />
                                <InfoRow
                                  label="Mobile"
                                  value={g.guardianAccount?.phone || "—"}
                                />
                              </div>
                              <div>
                                <InfoRow
                                  label="Email"
                                  value={g.guardianAccount?.user?.email || "—"}
                                />
                                <InfoRow
                                  label="Occupation"
                                  value={g.guardianAccount?.occupation || "—"}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-[#64748B]">
                          No additional guardian record linked.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === "education" && (
                  <div>
                    <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-4">
                      Education Qualification Information
                    </h3>
                    {educationDocs.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-[#64748B]">
                        No education qualification records uploaded yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {educationDocs.map((doc: any) => (
                          <div
                            key={doc.id}
                            className="rounded-xl border border-slate-200 overflow-hidden"
                          >
                            <div className="bg-[#5B7895] text-white px-4 py-2 text-xs font-bold flex items-center justify-between">
                              <span>{doc.title || doc.documentType || "Qualification"}</span>
                              <FileText className="w-3.5 h-3.5" />
                            </div>
                            <div className="p-3 bg-white">
                              <InfoRow label="Document Type" value={doc.documentType || "—"} />
                              <InfoRow label="Status" value={doc.verificationStatus || "VERIFIED"} />
                              <InfoRow
                                label="Uploaded"
                                value={
                                  doc.createdAt
                                    ? new Date(doc.createdAt).toLocaleDateString("en-IN")
                                    : "—"
                                }
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "qualifying" && (
                  <div>
                    <h3 className="text-sm font-bold text-[#123B5A] border-b border-slate-200 pb-2 mb-4">
                      Qualifying Exam Information
                    </h3>
                    {qualifyingDocs.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-[#64748B]">
                        No qualifying exam records uploaded yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {qualifyingDocs.map((doc: any) => (
                          <div
                            key={doc.id}
                            className="rounded-xl border border-slate-200 overflow-hidden"
                          >
                            <div className="bg-[#5B7895] text-white px-4 py-2 text-xs font-bold">
                              {doc.title || doc.documentType || "Qualifying Exam"}
                            </div>
                            <div className="p-3 bg-white">
                              <InfoRow label="Exam / Document" value={doc.documentType || "—"} />
                              <InfoRow label="Status" value={doc.verificationStatus || "VERIFIED"} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Correction Request Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={handleCloseCorrectionModal}
        title="Request Profile Correction"
      >
        <form onSubmit={handleSubmitCorrection} className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
              <p className="text-xs text-[#64748B]">
                Fill only the fields you want to update. All changes require Institution Admin approval before official records are updated.
              </p>

              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {formError}
                </div>
              )}

              {/* A. Personal Information */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 bg-slate-50/40">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#123B5A]">
                  A. Personal Information
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">Blood Group</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedBloodGroup || "—"}
                      </span>
                    </div>
                    <select
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      value={correctionForm.proposedBloodGroup || ""}
                      onChange={(e) => updateCorrectionField("proposedBloodGroup", e.target.value)}
                    >
                      <option value="">No change</option>
                      {ALLOWED_BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">Category</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedCategory || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="General / Management / OBC"
                      value={correctionForm.proposedCategory || ""}
                      onChange={(e) => updateCorrectionField("proposedCategory", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">Student Unique ID</label>
                      <span className="text-[10px] font-semibold text-amber-700">Locked</span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-slate-100 text-[#64748B] cursor-not-allowed"
                      type="text"
                      value={student?.studentUniqueId || "Not assigned"}
                      disabled
                      readOnly
                    />
                    <p className="text-[10px] text-amber-700">
                      Student Unique ID is institution-assigned and cannot be changed here.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">Department</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedDepartment || "—"}
                      </span>
                    </div>
                    <select
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      value={correctionForm.proposedDepartment || ""}
                      onChange={(e) => updateCorrectionField("proposedDepartment", e.target.value)}
                    >
                      <option value="">No change</option>
                      {departments.map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                          {department.code ? ` (${department.code})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B] flex items-center gap-1.5">
                        Email Address
                        {isEmailLocked && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                            Locked
                          </span>
                        )}
                      </label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[140px]" title={currentProfileValues.proposedEmail || "—"}>
                        Current: {currentProfileValues.proposedEmail || "—"}
                      </span>
                    </div>
                    <input
                      className={`w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B5A] ${
                        isEmailLocked
                          ? "bg-slate-100 text-[#64748B] cursor-not-allowed"
                          : "bg-white"
                      }`}
                      type="email"
                      disabled={isEmailLocked}
                      placeholder={
                        isEmailLocked
                          ? "Locked — already changed once"
                          : "student@example.com"
                      }
                      value={isEmailLocked ? "" : correctionForm.proposedEmail || ""}
                      onChange={(e) => updateCorrectionField("proposedEmail", e.target.value)}
                    />
                    {isEmailLocked && (
                      <p className="text-[10px] text-amber-700">
                        Email Address can only be changed once and is locked after approval.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B] flex items-center gap-1.5">
                        Phone Number
                        {isPhoneLocked && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                            Locked
                          </span>
                        )}
                      </label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedPhone || "—"}
                      </span>
                    </div>
                    <input
                      className={`w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B5A] ${
                        isPhoneLocked
                          ? "bg-slate-100 text-[#64748B] cursor-not-allowed"
                          : "bg-white"
                      }`}
                      type="tel"
                      disabled={isPhoneLocked}
                      placeholder={
                        isPhoneLocked
                          ? "Locked — already changed once"
                          : "+91 9876543210"
                      }
                      value={isPhoneLocked ? "" : correctionForm.proposedPhone || ""}
                      onChange={(e) => updateCorrectionField("proposedPhone", e.target.value)}
                    />
                    {isPhoneLocked && (
                      <p className="text-[10px] text-amber-700">
                        Phone Number can only be changed once and is locked after approval.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">Emergency Phone</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedEmergencyPhone || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="tel"
                      placeholder="+91 9988776655"
                      value={correctionForm.proposedEmergencyPhone || ""}
                      onChange={(e) => updateCorrectionField("proposedEmergencyPhone", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">Residential Address</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[140px]" title={currentProfileValues.proposedAddressLine || "—"}>
                        Current: {currentProfileValues.proposedAddressLine || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Street, Area, City, PIN"
                      value={correctionForm.proposedAddressLine || ""}
                      onChange={(e) => updateCorrectionField("proposedAddressLine", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">City / Town</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedCity || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="City or town"
                      value={correctionForm.proposedCity || ""}
                      onChange={(e) => updateCorrectionField("proposedCity", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">State</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedState || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="State"
                      value={correctionForm.proposedState || ""}
                      onChange={(e) => updateCorrectionField("proposedState", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#1E293B]">Pincode</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedPincode || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      inputMode="numeric"
                      placeholder="Pincode"
                      value={correctionForm.proposedPincode || ""}
                      onChange={(e) => updateCorrectionField("proposedPincode", e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* B. Parent Information */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 bg-slate-50/40">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#123B5A]">
                  B. Parent Information
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Father&apos;s Name</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]" title={currentProfileValues.proposedFatherName || "—"}>
                        {currentProfileValues.proposedFatherName || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Father's full name"
                      value={correctionForm.proposedFatherName || ""}
                      onChange={(e) => updateCorrectionField("proposedFatherName", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B] flex items-center gap-1">
                        Father&apos;s Phone
                        {isFatherPhoneLocked && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-amber-100 text-amber-800">
                            Locked
                          </span>
                        )}
                      </label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]">
                        {currentProfileValues.proposedFatherPhone || "—"}
                      </span>
                    </div>
                    <input
                      className={`w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B5A] ${
                        isFatherPhoneLocked
                          ? "bg-slate-100 text-[#64748B] cursor-not-allowed"
                          : "bg-white"
                      }`}
                      type="tel"
                      disabled={isFatherPhoneLocked}
                      placeholder={isFatherPhoneLocked ? "Locked" : "+91 9876543210"}
                      value={isFatherPhoneLocked ? "" : correctionForm.proposedFatherPhone || ""}
                      onChange={(e) => updateCorrectionField("proposedFatherPhone", e.target.value)}
                    />
                    {isFatherPhoneLocked && (
                      <p className="text-[10px] text-amber-700">
                        Changed once; locked after approval.
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B] flex items-center gap-1">
                        Father&apos;s Email
                        {isFatherEmailLocked && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-amber-100 text-amber-800">
                            Locked
                          </span>
                        )}
                      </label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]" title={currentProfileValues.proposedFatherEmail || "—"}>
                        {currentProfileValues.proposedFatherEmail || "—"}
                      </span>
                    </div>
                    <input
                      className={`w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B5A] ${
                        isFatherEmailLocked
                          ? "bg-slate-100 text-[#64748B] cursor-not-allowed"
                          : "bg-white"
                      }`}
                      type="email"
                      disabled={isFatherEmailLocked}
                      placeholder={isFatherEmailLocked ? "Locked" : "father@example.com"}
                      value={isFatherEmailLocked ? "" : correctionForm.proposedFatherEmail || ""}
                      onChange={(e) => updateCorrectionField("proposedFatherEmail", e.target.value)}
                    />
                    {isFatherEmailLocked && (
                      <p className="text-[10px] text-amber-700">
                        Changed once; locked after approval.
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Father&apos;s Occupation</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]">
                        {currentProfileValues.proposedFatherOccupation || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Occupation"
                      value={correctionForm.proposedFatherOccupation || ""}
                      onChange={(e) => updateCorrectionField("proposedFatherOccupation", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Father&apos;s Address</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]">
                        {currentProfileValues.proposedFatherAddress || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Father's address"
                      value={correctionForm.proposedFatherAddress || ""}
                      onChange={(e) => updateCorrectionField("proposedFatherAddress", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Mother&apos;s Name</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]" title={currentProfileValues.proposedMotherName || "—"}>
                        {currentProfileValues.proposedMotherName || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Mother's full name"
                      value={correctionForm.proposedMotherName || ""}
                      onChange={(e) => updateCorrectionField("proposedMotherName", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B] flex items-center gap-1">
                        Mother&apos;s Phone
                        {isMotherPhoneLocked && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-amber-100 text-amber-800">
                            Locked
                          </span>
                        )}
                      </label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]">
                        {currentProfileValues.proposedMotherPhone || "—"}
                      </span>
                    </div>
                    <input
                      className={`w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B5A] ${
                        isMotherPhoneLocked
                          ? "bg-slate-100 text-[#64748B] cursor-not-allowed"
                          : "bg-white"
                      }`}
                      type="tel"
                      disabled={isMotherPhoneLocked}
                      placeholder={isMotherPhoneLocked ? "Locked" : "+91 9876543210"}
                      value={isMotherPhoneLocked ? "" : correctionForm.proposedMotherPhone || ""}
                      onChange={(e) => updateCorrectionField("proposedMotherPhone", e.target.value)}
                    />
                    {isMotherPhoneLocked && (
                      <p className="text-[10px] text-amber-700">
                        Changed once; locked after approval.
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B] flex items-center gap-1">
                        Mother&apos;s Email
                        {isMotherEmailLocked && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-amber-100 text-amber-800">
                            Locked
                          </span>
                        )}
                      </label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]" title={currentProfileValues.proposedMotherEmail || "—"}>
                        {currentProfileValues.proposedMotherEmail || "—"}
                      </span>
                    </div>
                    <input
                      className={`w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B5A] ${
                        isMotherEmailLocked
                          ? "bg-slate-100 text-[#64748B] cursor-not-allowed"
                          : "bg-white"
                      }`}
                      type="email"
                      disabled={isMotherEmailLocked}
                      placeholder={isMotherEmailLocked ? "Locked" : "mother@example.com"}
                      value={isMotherEmailLocked ? "" : correctionForm.proposedMotherEmail || ""}
                      onChange={(e) => updateCorrectionField("proposedMotherEmail", e.target.value)}
                    />
                    {isMotherEmailLocked && (
                      <p className="text-[10px] text-amber-700">
                        Changed once; locked after approval.
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Mother&apos;s Occupation</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]">
                        {currentProfileValues.proposedMotherOccupation || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Occupation"
                      value={correctionForm.proposedMotherOccupation || ""}
                      onChange={(e) => updateCorrectionField("proposedMotherOccupation", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Mother&apos;s Address</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[90px]">
                        {currentProfileValues.proposedMotherAddress || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Mother's address"
                      value={correctionForm.proposedMotherAddress || ""}
                      onChange={(e) => updateCorrectionField("proposedMotherAddress", e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* C. Guardian Information */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 bg-slate-50/40">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#123B5A]">
                  C. Guardian Information
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Guardian Name</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[120px]">
                        Current: {currentProfileValues.proposedGuardianName || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Guardian full name"
                      value={correctionForm.proposedGuardianName || ""}
                      onChange={(e) => updateCorrectionField("proposedGuardianName", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Relationship</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedGuardianRelationship || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="e.g. Uncle, Aunt, Local Guardian"
                      value={correctionForm.proposedGuardianRelationship || ""}
                      onChange={(e) =>
                        updateCorrectionField("proposedGuardianRelationship", e.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Guardian Phone</label>
                      <span className="text-[10px] text-[#64748B]">
                        Current: {currentProfileValues.proposedGuardianPhone || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="tel"
                      placeholder="+91 9876543210"
                      value={correctionForm.proposedGuardianPhone || ""}
                      onChange={(e) => updateCorrectionField("proposedGuardianPhone", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Guardian Email</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[120px]">
                        Current: {currentProfileValues.proposedGuardianEmail || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="email"
                      placeholder="guardian@example.com"
                      value={correctionForm.proposedGuardianEmail || ""}
                      onChange={(e) => updateCorrectionField("proposedGuardianEmail", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-semibold text-[#1E293B]">Guardian Occupation</label>
                      <span className="text-[10px] text-[#64748B] truncate max-w-[120px]">
                        Current: {currentProfileValues.proposedGuardianOccupation || "—"}
                      </span>
                    </div>
                    <input
                      className="w-full h-9 px-2.5 text-xs border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B5A]"
                      type="text"
                      placeholder="Occupation"
                      value={correctionForm.proposedGuardianOccupation || ""}
                      onChange={(e) => updateCorrectionField("proposedGuardianOccupation", e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* D. Request Details */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 bg-white">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#123B5A]">
                  D. Request Details
                </h4>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#1E293B]">
                    Reason for Correction *
                  </label>
                  <textarea
                    required
                    rows={3}
                    className="w-full p-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B5A] bg-white"
                    placeholder="Explain why these fields need updating..."
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      if (formError) setFormError(null);
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#1E293B]">
                    Supporting Document (Optional — PDF, PNG, JPG, WebP, max 2 MB)
                  </label>
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => setSupportingFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-[#475569] file:mr-3 file:rounded-full file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#123B5A] hover:file:bg-slate-100"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#F1F5F9]">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={handleCloseCorrectionModal}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={submitting} disabled={submitting}>
                  Submit for Approval
                </Button>
              </div>
            </form>
      </Modal>
    </PortalLayout>
  );
}
