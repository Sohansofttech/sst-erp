"use client"

import * as React from "react"
import Link from "next/link"
import {
  Banknote,
  BriefcaseBusiness,
  Building2,
  Camera,
  ChevronsLeft,
  Edit3,
  ExternalLink,
  FileText,
  GraduationCap,
  Loader2,
  Lock,
  Mail,
  Phone,
  Save,
  Settings2,
  ShieldAlert,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react"
import { toast } from "sonner"

import { ErrorState, LoadingState } from "@/components/shared"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import {
  getProfilePageData,
  requestTeacherProfileCorrection,
  updateTeacherProfile,
  uploadTeacherDocument,
} from "@/lib/services/teacher.service"
import type { Institution } from "@/types/common"
import type { TeacherProfile, TeacherProfileCorrectionRequest } from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

export type ProfileInitialData = Awaited<ReturnType<typeof getProfilePageData>>

type ProfileTab =
  | "personal"
  | "employment"
  | "qualifications"
  | "contact"
  | "bank"
  | "documents"
  | "academic"
  | "account"

interface EditableProfileValues {
  dateOfBirth: string
  gender: string
  bloodGroup: string
  nationality: string
  maritalStatus: string
  personalEmail: string
  phone: string
  presentAddress: string
  permanentAddress: string
  emergencyContactName: string
  emergencyContactRelationship: string
  emergencyContactPhone: string
  emergencyContactEmail: string
}

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
const MARITAL_STATUSES = ["Single", "Married", "Divorced", "Widowed"]
const TEACHER_DOCUMENT_CATEGORIES = [
  "CV / Resume",
  "Education Certificate",
  "Experience Certificate",
  "Identity Proof",
  "Address Proof",
  "Professional Certificate",
]

const display = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === "" ? "Not recorded" : String(value)

const dateDisplay = (value?: string | null) =>
  value ? new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString() : "Not recorded"

const correctionFields: Array<[string, string]> = [
  ["fullName", "Full name"],
  ["employeeCode", "Employee ID"],
  ["designation", "Designation"],
  ["departmentName", "Department"],
  ["employmentType", "Employment type"],
  ["joiningDate", "Joining date"],
  ["employmentStatus", "Employment status"],
  ["email", "Official email"],
  ["experienceYears", "Experience"],
  ["previousInstitution", "Previous institution"],
  ["reportingManager", "Reporting manager"],
  ["staffCategory", "Staff category"],
  ["qualification", "Qualification"],
]

function buildEditableState(p: TeacherProfile | null | undefined): EditableProfileValues {
  return {
    dateOfBirth: p?.dateOfBirth ? p.dateOfBirth.slice(0, 10) : "",
    gender: p?.gender ? String(p.gender).toUpperCase() : "",
    bloodGroup: p?.bloodGroup ?? "",
    nationality: p?.nationality ?? "",
    maritalStatus: p?.maritalStatus ?? "",
    personalEmail: p?.personalEmail ?? "",
    phone: p?.phone ?? "",
    presentAddress: p?.presentAddress ?? "",
    permanentAddress: p?.permanentAddress ?? "",
    emergencyContactName: p?.emergencyContactName ?? "",
    emergencyContactRelationship: p?.emergencyContactRelationship ?? "",
    emergencyContactPhone: p?.emergencyContactPhone ?? "",
    emergencyContactEmail: p?.emergencyContactEmail ?? "",
  }
}

function formatStatusLabel(status: TeacherProfile["status"]) {
  switch (status) {
    case "active":
      return "ACTIVE"
    case "on_leave":
      return "ON LEAVE"
    case "inactive":
      return "INACTIVE"
    default:
      return "ACTIVE"
  }
}

function InfoRow({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[128px_minmax(0,1fr)] items-baseline gap-2.5 border-b border-slate-100 py-2 last:border-b-0 text-xs sm:text-[13px]">
      <span className="shrink-0 text-right font-medium text-[#64748B]">{label} :</span>
      <span className="min-w-0 break-words font-semibold text-[#1E293B]">{value || "—"}</span>
    </div>
  )
}

function RequestList({ requests }: { requests: TeacherProfileCorrectionRequest[] }) {
  if (!requests.length) {
    return (
      <p className="text-xs sm:text-sm text-muted-foreground">
        No profile correction requests submitted.
      </p>
    )
  }
  return (
    <div className="space-y-3">
      {requests.map((request) => (
        <div key={request.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-[#1E293B]">
                {correctionFields.find(([key]) => key === request.fieldName)?.[1] || request.fieldName}
              </p>
              <p className="text-xs text-muted-foreground">
                Submitted {new Date(request.createdAt).toLocaleString()}
              </p>
            </div>
            <Badge
              variant="outline"
              className={
                request.status.toLowerCase() === "approved"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : request.status.toLowerCase() === "rejected"
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
              }
            >
              {request.status}
            </Badge>
          </div>
          <p className="mt-2 rounded-lg border bg-white p-2 text-xs sm:text-sm">
            <span className="text-slate-500">{display(request.currentValue)} → </span>
            <strong>{request.requestedValue}</strong>
          </p>
          <p className="mt-2 text-xs sm:text-sm text-slate-600">Reason: {request.reason}</p>
          {request.reviewNote && (
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Review note: {request.reviewNote}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

export function TeacherProfileClient({ initialData = null }: { initialData?: ProfileInitialData | null }) {
  const { slug, role, availableRoles, user: roleUser } = useTeacherRole()
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [profile, setProfile] = React.useState<TeacherProfile | null>(initialData?.profile ?? null)
  const [institution, setInstitution] = React.useState<Institution | null>(initialData?.institution ?? null)
  const [editing, setEditing] = React.useState(false)
  const [activeTab, setActiveTab] = React.useState<ProfileTab>("personal")
  const [saving, setSaving] = React.useState(false)
  const [formValues, setFormValues] = React.useState<EditableProfileValues>(() =>
    buildEditableState(initialData?.profile)
  )

  // Photo upload state
  const photoInputRef = React.useRef<HTMLInputElement>(null)
  const [photoUploading, setPhotoUploading] = React.useState(false)

  // HR Correction request state
  const [correctionField, setCorrectionField] = React.useState("designation")
  const [correctionValue, setCorrectionValue] = React.useState("")
  const [correctionReason, setCorrectionReason] = React.useState("")
  const [submittingCorrection, setSubmittingCorrection] = React.useState(false)

  // Document upload state
  const [docType, setDocType] = React.useState(TEACHER_DOCUMENT_CATEGORIES[0])
  const [docTitle, setDocTitle] = React.useState("")
  const [docFile, setDocFile] = React.useState<File | null>(null)
  const [uploadingDoc, setUploadingDoc] = React.useState(false)
  const docInputRef = React.useRef<HTMLInputElement>(null)

  const fetchProfileData = React.useCallback(() => getProfilePageData(slug), [slug])

  const syncProfile = React.useCallback((data: ProfileInitialData) => {
    setProfile(data.profile)
    setInstitution(data.institution)
    setFormValues(buildEditableState(data.profile))
  }, [])

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      syncProfile(await fetchProfileData())
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load teacher profile.")
    } finally {
      setLoading(false)
    }
  }, [fetchProfileData, syncProfile])

  React.useEffect(() => {
    if (initialData) return
    let active = true
    fetchProfileData()
      .then((data) => {
        if (active) syncProfile(data)
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load teacher profile.")
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [fetchProfileData, initialData, syncProfile])

  const baselineValues = React.useMemo(() => buildEditableState(profile), [profile])
  const dirty = React.useMemo(
    () =>
      Boolean(
        profile &&
          (Object.keys(formValues) as Array<keyof EditableProfileValues>).some(
            (key) => formValues[key] !== baselineValues[key]
          )
      ),
    [baselineValues, formValues, profile]
  )

  React.useEffect(() => {
    if (!editing || !dirty) return
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", protect)
    return () => window.removeEventListener("beforeunload", protect)
  }, [editing, dirty])

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return

    setPhotoUploading(true)
    try {
      const formData = new FormData()
      formData.append("file", file)
      const res = await fetch(`/api/campus/${slug}/teacher/profile/photo`, {
        method: "POST",
        credentials: "include",
        body: formData,
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to upload photo.")
        return
      }
      const nextUrl: string | undefined = json.data?.avatarUrl ?? undefined
      setProfile((prev) => (prev ? { ...prev, photoUrl: nextUrl } : prev))
      window.dispatchEvent(
        new CustomEvent("teacherAvatarUpdated", {
          detail: { avatarUrl: nextUrl ?? null },
        })
      )
      toast.success("Profile photo updated")
    } catch {
      toast.error("Failed to upload profile photo.")
    } finally {
      setPhotoUploading(false)
    }
  }

  const handleRemovePhoto = async () => {
    if (!profile?.photoUrl || photoUploading) return
    setPhotoUploading(true)
    try {
      const res = await fetch(`/api/campus/${slug}/teacher/profile/photo`, {
        method: "DELETE",
        credentials: "include",
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to remove photo.")
        return
      }
      setProfile((prev) => (prev ? { ...prev, photoUrl: undefined } : prev))
      window.dispatchEvent(
        new CustomEvent("teacherAvatarUpdated", {
          detail: { avatarUrl: null },
        })
      )
      toast.success("Profile photo removed")
    } catch {
      toast.error("Failed to remove profile photo.")
    } finally {
      setPhotoUploading(false)
    }
  }

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!profile) return

    const patch: Partial<EditableProfileValues> = {}
    for (const key of Object.keys(formValues) as Array<keyof EditableProfileValues>) {
      if (formValues[key] !== baselineValues[key]) {
        patch[key] = formValues[key]
      }
    }
    if (Object.keys(patch).length === 0) {
      setEditing(false)
      return
    }

    setSaving(true)
    try {
      const updated = await updateTeacherProfile(patch)
      setProfile(updated)
      setFormValues(buildEditableState(updated))
      toast.success("Profile changes saved")
      setEditing(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile changes.")
    } finally {
      setSaving(false)
    }
  }

  const handleCancelEdit = () => {
    setFormValues(buildEditableState(profile))
    setEditing(false)
  }

  const submitCorrection = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmittingCorrection(true)
    try {
      const updated = await requestTeacherProfileCorrection(
        correctionField,
        correctionValue,
        correctionReason
      )
      setProfile(updated)
      setCorrectionValue("")
      setCorrectionReason("")
      toast.success("Correction request submitted to HR for review")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit correction request.")
    } finally {
      setSubmittingCorrection(false)
    }
  }

  const handleDocumentUpload = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!docFile || !docTitle.trim() || uploadingDoc) {
      if (!docTitle.trim()) toast.error("Please enter a document title.")
      else if (!docFile) toast.error("Please select a document file to upload.")
      return
    }
    setUploadingDoc(true)
    try {
      const fd = new FormData()
      fd.append("file", docFile)
      fd.append("folder", "materials")
      const uploadRes = await fetch("/api/shared/files", {
        method: "POST",
        credentials: "include",
        body: fd,
      })
      const uploadJson = await uploadRes.json()
      if (!uploadRes.ok || !uploadJson.success) {
        throw new Error(uploadJson.error || "Failed to upload document file.")
      }
      const updated = await uploadTeacherDocument({
        documentType: docType,
        title: docTitle.trim(),
        fileName: uploadJson.data.fileName || docFile.name,
        fileUrl: uploadJson.data.fileUrl,
      })
      setProfile(updated)
      setDocTitle("")
      setDocFile(null)
      if (docInputRef.current) docInputRef.current.value = ""
      toast.success("Document uploaded and queued for HR verification")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload document.")
    } finally {
      setUploadingDoc(false)
    }
  }

  const toggleEditing = () => {
    if (editing && dirty && !window.confirm("Discard unsaved profile changes?")) return
    if (editing && profile) {
      setFormValues(buildEditableState(profile))
    }
    setEditing((value) => !value)
    if (!editing && activeTab !== "personal" && activeTab !== "contact") {
      setActiveTab("personal")
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Teacher Profile"
        description="Fetching your institutional profile."
      />
    )
  }
  if (error || !profile) {
    return (
      <ErrorState
        title="Unable to load profile"
        description={error ?? "Profile data unavailable."}
        onRetry={() => void loadData()}
      />
    )
  }

  const initials = profile.fullName
    .split(" ")
    .filter((part) => !part.endsWith("."))
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
  const requests = profile.correctionRequests ?? []
  const documents = profile.documents ?? []
  const qualifications = profile.qualifications ?? []
  const responsibilities = profile.academicResponsibilities ?? []
  const assignedClassesSummary = Array.from(
    new Set(
      responsibilities
        .filter((item) => item.className || item.section)
        .map((item) => `${display(item.className)} - Section ${display(item.section)}`)
    )
  ).join(", ")
  const portalRolesSummary = (availableRoles.length > 0 ? availableRoles : [role])
    .map((r) => (r === "hod" ? "HoD" : r === "class_teacher" ? "Class Teacher" : "Subject Teacher"))
    .join(" · ")
  const homeroomLabel = profile.classTeacherOf || roleUser?.homeroomClass || null
  const updateField = (key: keyof EditableProfileValues, value: string) =>
    setFormValues((current) => ({ ...current, [key]: value }))

  const tabs: Array<{
    id: ProfileTab
    label: string
    icon: React.ComponentType<{ className?: string }>
    count?: number
  }> = [
    { id: "personal", label: "Personal", icon: UserRound },
    { id: "employment", label: "Employment", icon: BriefcaseBusiness },
    {
      id: "qualifications",
      label: "Qualifications & Experience",
      icon: GraduationCap,
      count: qualifications.length,
    },
    { id: "contact", label: "Contact & Family", icon: Phone },
    { id: "bank", label: "Bank", icon: Banknote },
    {
      id: "documents",
      label: "Documents",
      icon: FileText,
      count: documents.length,
    },
    {
      id: "academic",
      label: "Academic Responsibilities",
      icon: Building2,
      count: responsibilities.length,
    },
    { id: "account", label: "Account Settings", icon: Settings2 },
  ]

  const statusBadgeClass =
    profile.status === "on_leave"
      ? "border-amber-200 bg-amber-50 text-amber-800"
      : profile.status === "inactive"
        ? "border-rose-200 bg-rose-50 text-rose-700"
        : "border-emerald-200 bg-emerald-50 text-emerald-700"

  return (
    <div className="space-y-5">
      {/* Top Header Bar (Matches Student Profile) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-2xl font-bold text-[#123B5A]">Profile</h1>
            <span className="truncate text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              {profile.fullName}
            </span>
          </div>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
            Your faculty profile and institutional records
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={toggleEditing}
            leftIcon={<Edit3 className="size-3.5" />}
          >
            {editing ? "Done Editing" : "Edit Profile"}
          </Button>
        </div>
      </div>

      {/* Main 2-Column Profile Layout */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[290px_1fr]">
        {/* Left Summary Card */}
        <aside className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex flex-col items-center text-center">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handlePhotoUpload}
              className="hidden"
              aria-label="Upload teacher profile photo"
            />
            <div className="group relative">
              <Avatar className="size-28 rounded-2xl border border-slate-200 shadow-sm">
                {profile.photoUrl ? (
                  <AvatarImage
                    src={profile.photoUrl}
                    alt={profile.fullName}
                    className="rounded-2xl object-cover"
                  />
                ) : null}
                <AvatarFallback className="rounded-2xl bg-gradient-to-br from-[#123B5A] to-[#1E5682] text-2xl font-bold text-white">
                  {initials || "T"}
                </AvatarFallback>
              </Avatar>
              <button
                type="button"
                data-button-style="preserve"
                disabled={photoUploading}
                onClick={() => photoInputRef.current?.click()}
                title={profile.photoUrl ? "Change Profile Photo" : "Upload Profile Photo"}
                aria-label={profile.photoUrl ? "Change Profile Photo" : "Upload Profile Photo"}
                className="absolute -right-2 -bottom-2 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-[#123B5A] shadow-sm transition-all hover:-translate-y-0.5 hover:bg-slate-50 active:scale-95 disabled:opacity-60"
              >
                {photoUploading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Camera className="size-3.5" />
                )}
              </button>
            </div>

            {profile.photoUrl && (
              <button
                type="button"
                data-button-style="preserve"
                disabled={photoUploading}
                onClick={() => void handleRemovePhoto()}
                className="mt-2.5 inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-rose-600 disabled:opacity-50"
              >
                <Trash2 className="size-3" />
                Remove photo
              </button>
            )}

            <h2 className="mt-3 break-words text-base font-bold uppercase tracking-tight text-[#0284C7]">
              {display(profile.fullName)}
            </h2>
            <Badge variant="outline" className={`mt-1.5 font-bold ${statusBadgeClass}`}>
              {formatStatusLabel(profile.status)}
            </Badge>

            <p className="mt-2.5 text-xs font-medium text-[#475569]">
              {display(profile.designation)}
            </p>
            <p className="mt-1 font-mono text-xs font-bold text-[#1E293B]">
              {display(profile.employeeCode)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748B]">
              {display(profile.departmentName)}
            </p>
          </div>

          <Separator className="my-4" />

          <div className="space-y-2 text-[11px]">
            <div className="flex gap-2">
              <span className="shrink-0 font-medium text-[#64748B]">Roles :</span>
              <span className="font-semibold text-[#1E293B]">{portalRolesSummary}</span>
            </div>
            {homeroomLabel && (
              <div className="flex gap-2">
                <span className="shrink-0 font-medium text-[#64748B]">Class Teacher :</span>
                <span className="font-semibold text-[#1E293B]">{homeroomLabel}</span>
              </div>
            )}
            <div className="flex gap-2">
              <span className="shrink-0 font-medium text-[#64748B]">Classes :</span>
              <span className="font-semibold text-[#1E293B]">
                {assignedClassesSummary || "Not assigned"}
              </span>
            </div>
            <div className="flex gap-2">
              <span className="shrink-0 font-medium text-[#64748B]">Institution :</span>
              <span className="font-semibold text-[#1E293B]">{display(institution?.name)}</span>
            </div>
            <div className="flex gap-2">
              <span className="shrink-0 font-medium text-[#64748B]">Joining :</span>
              <span className="font-semibold text-[#1E293B]">{dateDisplay(profile.joiningDate)}</span>
            </div>
            <div className="flex gap-2">
              <span className="shrink-0 font-medium text-[#64748B]">Official :</span>
              <span className="break-all font-semibold text-[#1E293B]">{display(profile.email)}</span>
            </div>
            <div className="flex gap-2">
              <span className="shrink-0 font-medium text-[#64748B]">Contact :</span>
              <span className="font-semibold text-[#1E293B]">{display(profile.phone)}</span>
            </div>
            <div className="flex items-center gap-1.5 pt-1 text-[#64748B]">
              <Mail className="size-3 shrink-0" />
              <span className="break-all">{display(profile.personalEmail)}</span>
            </div>
          </div>
        </aside>

        {/* Right Tabbed Details Card */}
        <section className="min-w-0 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
          {/* Underline Navigation Tabs (Wrapped cleanly so nothing clips on any viewport) */}
          <div
            role="tablist"
            aria-label="Teacher Profile Sections"
            className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50/50 px-3 pt-2 sm:px-4"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  data-button-style="preserve"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-semibold transition-all ${
                    isActive
                      ? "rounded-t-lg border-[#0EA5E9] bg-white text-[#0284C7]"
                      : "rounded-t-lg border-transparent text-[#64748B] hover:bg-white/60 hover:text-[#1E293B]"
                  }`}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {typeof tab.count === "number" && (
                    <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#0EA5E9] px-1 text-[10px] font-bold text-white">
                      {tab.count}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="space-y-6 p-4 sm:p-6">
            {/* 1. Personal Information */}
            {activeTab === "personal" && (
              <>
                <div>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <h3 className="text-sm font-bold text-[#123B5A]">Personal Information</h3>
                    {editing && (
                      <span className="text-[11px] font-medium text-[#64748B]">
                        Full name is HR-controlled; edit permitted personal details below.
                      </span>
                    )}
                  </div>

                  {editing ? (
                    <form onSubmit={(e) => void handleSave(e)} className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="prof-fullname">Full name (HR controlled)</Label>
                        <Input id="prof-fullname" value={profile.fullName} disabled />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prof-dob">Date of birth</Label>
                        <Input
                          id="prof-dob"
                          type="date"
                          value={formValues.dateOfBirth}
                          onChange={(e) => updateField("dateOfBirth", e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prof-gender">Gender</Label>
                        <select
                          id="prof-gender"
                          value={formValues.gender}
                          onChange={(e) => updateField("gender", e.target.value)}
                          className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm"
                        >
                          <option value="">Not specified</option>
                          <option value="MALE">Male</option>
                          <option value="FEMALE">Female</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prof-bg">Blood group</Label>
                        <select
                          id="prof-bg"
                          value={formValues.bloodGroup}
                          onChange={(e) => updateField("bloodGroup", e.target.value)}
                          className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm"
                        >
                          <option value="">Not specified</option>
                          {BLOOD_GROUPS.map((bg) => (
                            <option key={bg} value={bg}>
                              {bg}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prof-nat">Nationality</Label>
                        <Input
                          id="prof-nat"
                          maxLength={100}
                          value={formValues.nationality}
                          onChange={(e) => updateField("nationality", e.target.value)}
                          placeholder="e.g. Indian"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prof-marital">Marital status</Label>
                        <select
                          id="prof-marital"
                          value={formValues.maritalStatus}
                          onChange={(e) => updateField("maritalStatus", e.target.value)}
                          className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm"
                        >
                          <option value="">Not specified</option>
                          {MARITAL_STATUSES.map((ms) => (
                            <option key={ms} value={ms}>
                              {ms}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prof-pemail">Personal email</Label>
                        <Input
                          id="prof-pemail"
                          type="email"
                          maxLength={254}
                          value={formValues.personalEmail}
                          onChange={(e) => updateField("personalEmail", e.target.value)}
                          placeholder="personal@example.com"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prof-phone">Mobile</Label>
                        <Input
                          id="prof-phone"
                          maxLength={32}
                          value={formValues.phone}
                          onChange={(e) => updateField("phone", e.target.value)}
                          placeholder="+91 98XXXXXXXX"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 sm:col-span-2">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={saving}
                          onClick={handleCancelEdit}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={saving || !dirty}
                        >
                          {saving ? (
                            "Saving…"
                          ) : (
                            <>
                              <Save className="size-4" />
                              Save Changes
                            </>
                          )}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
                      <div>
                        <InfoRow label="Full name" value={display(profile.fullName)} />
                        <InfoRow label="Gender" value={display(profile.gender)} />
                        <InfoRow label="Nationality" value={display(profile.nationality)} />
                        <InfoRow label="Personal email" value={display(profile.personalEmail)} />
                      </div>
                      <div>
                        <InfoRow label="Date of birth" value={dateDisplay(profile.dateOfBirth)} />
                        <InfoRow label="Blood group" value={display(profile.bloodGroup)} />
                        <InfoRow label="Marital status" value={display(profile.maritalStatus)} />
                        <InfoRow label="Mobile" value={display(profile.phone)} />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-3 border-b border-slate-200 pb-2 text-sm font-bold text-[#123B5A]">
                    Profile Correction Requests
                  </h3>
                  <p className="mb-3 text-xs text-slate-500">
                    Request HR review for locked institutional information.
                  </p>
                  <RequestList requests={requests} />
                </div>
              </>
            )}

            {/* 2. Professional / Employment */}
            {activeTab === "employment" && (
              <>
                <div>
                  <h3 className="mb-3 border-b border-slate-200 pb-2 text-sm font-bold text-[#123B5A]">
                    Professional / Employment
                  </h3>
                  <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
                    <div>
                      <InfoRow label="Employee ID" value={display(profile.employeeCode)} />
                      <InfoRow label="Department" value={display(profile.departmentName)} />
                      <InfoRow label="Employment type" value={display(profile.employmentType)} />
                      <InfoRow
                        label="Experience"
                        value={
                          profile.experienceYears == null
                            ? "Not recorded"
                            : `${profile.experienceYears} years`
                        }
                      />
                      <InfoRow label="Reporting manager" value={display(profile.reportingManager)} />
                      <InfoRow label="Portal roles" value={portalRolesSummary} />
                      <InfoRow label="Official email" value={display(profile.email)} />
                    </div>
                    <div>
                      <InfoRow label="Institution" value={display(institution?.name)} />
                      <InfoRow label="Designation (HR)" value={display(profile.designation)} />
                      <InfoRow
                        label="Class Teacher section"
                        value={homeroomLabel || "Not assigned"}
                      />
                      <InfoRow
                        label="Assigned classes"
                        value={assignedClassesSummary || "Not assigned"}
                      />
                      <InfoRow label="Joining date" value={dateDisplay(profile.joiningDate)} />
                      <InfoRow
                        label="Previous institution"
                        value={display(profile.previousInstitution)}
                      />
                      <InfoRow
                        label="Employment status"
                        value={display(profile.employmentStatus || formatStatusLabel(profile.status))}
                      />
                      <InfoRow label="Staff category" value={display(profile.staffCategory)} />
                    </div>
                  </div>
                </div>

                <Card className="border-amber-200 bg-amber-50/70 shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <ShieldAlert className="size-4 text-amber-700" />
                      Request a locked-field correction
                    </CardTitle>
                    <CardDescription>
                      HR controlled values remain read-only until reviewed.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form
                      onSubmit={(event) => void submitCorrection(event)}
                      className="grid gap-3 md:grid-cols-2"
                    >
                      <div className="space-y-1">
                        <Label htmlFor="correction-field">Field</Label>
                        <select
                          id="correction-field"
                          value={correctionField}
                          onChange={(event) => setCorrectionField(event.target.value)}
                          className="h-10 w-full rounded-md border bg-white px-3 text-sm"
                        >
                          {correctionFields.map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="correction-value">Correct value</Label>
                        <Input
                          id="correction-value"
                          value={correctionValue}
                          maxLength={500}
                          onChange={(event) => setCorrectionValue(event.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="correction-reason">Reason</Label>
                        <textarea
                          id="correction-reason"
                          value={correctionReason}
                          maxLength={2000}
                          onChange={(event) => setCorrectionReason(event.target.value)}
                          required
                          minLength={5}
                          rows={3}
                          className="w-full rounded-md border bg-white px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="flex justify-end md:col-span-2">
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={submittingCorrection || !profile.extendedProfileFieldsAvailable}
                        >
                          {submittingCorrection ? "Submitting…" : "Submit Correction Request"}
                        </Button>
                      </div>
                      {!profile.extendedProfileFieldsAvailable && (
                        <p className="text-xs text-amber-900 md:col-span-2">
                          Correction requests require the teacher profile migration on this development database.
                        </p>
                      )}
                    </form>
                  </CardContent>
                </Card>

                <RequestList requests={requests} />
              </>
            )}

            {/* 3. Qualifications & Experience */}
            {activeTab === "qualifications" && (
              <div className="space-y-4">
                <h3 className="border-b border-slate-200 pb-2 text-sm font-bold text-[#123B5A]">
                  Qualifications &amp; Experience
                </h3>
                {qualifications.length ? (
                  <div className="space-y-3">
                    {qualifications.map((item) => (
                      <div key={item.id} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap justify-between gap-2">
                          <strong className="text-sm text-[#123B5A]">{display(item.degree)}</strong>
                          <span className="text-xs sm:text-sm text-slate-500">
                            {display(item.passingYear)} · {display(item.grade)}
                          </span>
                        </div>
                        <div className="mt-2 grid gap-x-8 md:grid-cols-2">
                          <div>
                            <InfoRow label="Specialization" value={display(item.specialization)} />
                            <InfoRow
                              label="College / University"
                              value={display(item.collegeOrUniversity)}
                            />
                            <InfoRow label="Previous role" value={display(item.previousRole)} />
                          </div>
                          <div>
                            <InfoRow label="Subjects taught" value={display(item.subjectsTaught)} />
                            <InfoRow label="Certificate" value={display(item.certificateUrl)} />
                            <InfoRow label="Achievements" value={display(item.achievements)} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    No qualification records are available.{" "}
                    {profile.qualification
                      ? `Recorded qualification: ${profile.qualification}.`
                      : "Not recorded."}
                  </p>
                )}
                <InfoRow
                  label="Total experience"
                  value={
                    profile.experienceYears == null
                      ? "Not recorded"
                      : `${profile.experienceYears} years`
                  }
                />
              </div>
            )}

            {/* 4. Contact & Family */}
            {activeTab === "contact" && (
              <div className="space-y-4">
                <div className="border-b border-slate-200 pb-2">
                  <h3 className="text-sm font-bold text-[#123B5A]">Contact &amp; Family</h3>
                  <p className="text-xs text-muted-foreground">
                    Personal contact details can be edited using Edit Profile; official institutional email remains controlled by HR.
                  </p>
                </div>

                <form onSubmit={(event) => void handleSave(event)} className="grid gap-4 sm:grid-cols-2">
                  {(
                    [
                      ["phone", "Mobile / contact phone"],
                      ["personalEmail", "Personal email"],
                      ["presentAddress", "Present address"],
                      ["permanentAddress", "Permanent address"],
                      ["emergencyContactName", "Emergency contact name"],
                      ["emergencyContactRelationship", "Relationship"],
                      ["emergencyContactPhone", "Emergency contact phone"],
                      ["emergencyContactEmail", "Emergency contact email"],
                    ] as Array<[keyof EditableProfileValues, string]>
                  ).map(([key, label]) => (
                    <div key={key} className="space-y-1">
                      <Label htmlFor={`profile-${key}`}>{label}</Label>
                      <Input
                        id={`profile-${key}`}
                        value={formValues[key]}
                        disabled={!editing}
                        maxLength={key.toLowerCase().includes("address") ? 500 : 254}
                        type={key.toLowerCase().includes("email") ? "email" : "text"}
                        onChange={(event) => updateField(key, event.target.value)}
                        placeholder="Not recorded"
                      />
                    </div>
                  ))}
                  {editing && (
                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 sm:col-span-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={saving}
                        onClick={handleCancelEdit}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" variant="primary" disabled={saving || !dirty}>
                        {saving ? (
                          "Saving…"
                        ) : (
                          <>
                            <Save className="size-4" />
                            Save Changes
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </form>
              </div>
            )}

            {/* 5. Bank Information (Strictly Restricted to HR/Admin) */}
            {activeTab === "bank" && (
              <div className="space-y-4">
                <h3 className="border-b border-slate-200 pb-2 text-sm font-bold text-[#123B5A]">
                  Bank Information
                </h3>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <Lock className="mb-2 size-5 text-slate-600" />
                  <p className="text-sm font-semibold text-[#1E293B]">Restricted information</p>
                  <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
                    Bank account and proof records are restricted to authorised HR and administrative staff. They are never included in teacher profile responses.
                  </p>
                </div>
              </div>
            )}

            {/* 6. Documents */}
            {activeTab === "documents" && (
              <div className="space-y-5">
                <h3 className="border-b border-slate-200 pb-2 text-sm font-bold text-[#123B5A]">
                  Documents
                </h3>
                {documents.length ? (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[520px] text-left text-xs sm:text-sm">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr className="border-b">
                          <th className="p-2.5">Category &amp; Document</th>
                          <th className="p-2.5">File</th>
                          <th className="p-2.5">Uploaded</th>
                          <th className="p-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {documents.map((item) => (
                          <tr key={item.id} className="border-b last:border-b-0">
                            <td className="p-2.5">
                              <p className="font-semibold text-[#1E293B]">
                                {display(item.title || item.documentType)}
                              </p>
                              <p className="text-[11px] text-slate-500">{item.documentType}</p>
                            </td>
                            <td className="p-2.5">
                              {item.fileUrl ? (
                                <a
                                  className="inline-flex items-center gap-1 font-medium text-[#0284C7] hover:underline"
                                  href={item.fileUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <span>{display(item.fileName || "Open document")}</span>
                                  <ExternalLink className="size-3" />
                                </a>
                              ) : (
                                display(item.fileName)
                              )}
                            </td>
                            <td className="p-2.5 text-slate-600">
                              {item.uploadedAt
                                ? new Date(item.uploadedAt).toLocaleDateString()
                                : "Not recorded"}
                            </td>
                            <td className="p-2.5">
                              <Badge
                                variant="outline"
                                className={
                                  item.status === "approved"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 uppercase"
                                    : item.status === "rejected"
                                      ? "border-rose-200 bg-rose-50 text-rose-700 uppercase"
                                      : "border-amber-200 bg-amber-50 text-amber-800 uppercase"
                                }
                              >
                                {item.status}
                              </Badge>
                              {item.verificationNote && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {item.verificationNote}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    No CV, education/experience certificates, identity/address proof, professional certificates, or appointment letter records are available.
                  </p>
                )}

                <Card className="border-slate-200 bg-slate-50/70 shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm text-[#123B5A]">
                      <Upload className="size-4 text-[#F5A000]" />
                      Upload Supporting Document
                    </CardTitle>
                    <CardDescription>
                      Upload your CV, educational/experience certificates, or identity proof for HR verification. Appointment letters remain HR-managed.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form
                      onSubmit={(e) => void handleDocumentUpload(e)}
                      className="grid gap-3 md:grid-cols-2"
                    >
                      <div className="space-y-1">
                        <Label htmlFor="doc-category">Document Type</Label>
                        <select
                          id="doc-category"
                          value={docType}
                          onChange={(e) => setDocType(e.target.value)}
                          className="h-10 w-full rounded-md border bg-white px-3 text-sm"
                        >
                          {TEACHER_DOCUMENT_CATEGORIES.map((category) => (
                            <option key={category} value={category}>
                              {category}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="doc-title">Document Title</Label>
                        <Input
                          id="doc-title"
                          value={docTitle}
                          maxLength={160}
                          onChange={(e) => setDocTitle(e.target.value)}
                          placeholder="e.g., M.Sc. Degree Certificate"
                          required
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="doc-file">File (PDF, DOC/DOCX, PNG, JPG · max 15 MB)</Label>
                        <Input
                          id="doc-file"
                          ref={docInputRef}
                          type="file"
                          accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                          onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                          className="bg-white"
                          required
                        />
                      </div>
                      <div className="flex justify-end md:col-span-2">
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={uploadingDoc || !profile.extendedProfileFieldsAvailable}
                        >
                          {uploadingDoc ? (
                            <>
                              <Loader2 className="size-4 animate-spin" />
                              Uploading…
                            </>
                          ) : (
                            <>
                              <Upload className="size-4" />
                              Upload Document
                            </>
                          )}
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* 7. Academic Responsibilities */}
            {activeTab === "academic" && (
              <div className="space-y-4">
                <h3 className="border-b border-slate-200 pb-2 text-sm font-bold text-[#123B5A]">
                  Academic Responsibilities
                </h3>
                {responsibilities.length ? (
                  <div className="space-y-3">
                    {responsibilities.map((item) => (
                      <div key={item.id} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-center gap-2 font-semibold text-[#123B5A]">
                          {display(item.academicYear)} · {display(item.className)} /{" "}
                          {display(item.section)}
                          {item.isClassTeacher && <Badge>Class Teacher</Badge>}
                        </div>
                        <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
                          Semester {display(item.semester)} · {display(item.studentCount)} students · Subjects:{" "}
                          {item.subjects.length ? item.subjects.join(", ") : "Not recorded"}
                        </p>
                        {item.timetable.length > 0 && (
                          <ul className="mt-2 grid gap-1 text-xs sm:text-sm sm:grid-cols-2">
                            {item.timetable.map((slot, index) => (
                              <li key={`${item.id}-${index}`}>
                                {slot.day}, period {display(slot.period)} ·{" "}
                                {display(slot.startTime)}–{display(slot.endTime)} ·{" "}
                                {display(slot.room)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    No academic responsibilities are linked to this teacher or staff record.
                  </p>
                )}
              </div>
            )}

            {/* 8. Account Settings */}
            {activeTab === "account" && (
              <div className="space-y-4">
                <h3 className="border-b border-slate-200 pb-2 text-sm font-bold text-[#123B5A]">
                  Account Settings
                </h3>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Manage teacher account preferences and session security from Settings.
                </p>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs text-muted-foreground">
                    Account email: <strong className="text-[#1E293B]">{display(profile.email)}</strong>
                  </p>
                  <Button asChild variant="navy" size="sm">
                    <Link href={`/campus/${slug}/teacher/settings`}>
                      <Settings2 className="size-4" />
                      Open Settings
                    </Link>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
