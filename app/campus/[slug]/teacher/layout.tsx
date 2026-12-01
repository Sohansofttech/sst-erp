import { Suspense } from "react"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { ForbiddenError, getSession } from "@/lib/auth/session"
import { getTeacherSession } from "@/lib/auth/teacher-session"
import { LoadingState } from "@/components/shared/StateViews"
import { TeacherPortalShell } from "./teacher-portal-shell"
import type { TeacherRole } from "@/lib/auth/roles"
import { resolvePortalBrandingSnapshot } from "@/lib/services/portal-branding.service"

function formatInstitutionName(slug: string): string {
  if (slug === "demo-school") return "Vidya Niketan Public School"
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function getInitials(name: string): string {
  if (!name) return "T"
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
}

async function TeacherLayoutResolver({
  params,
  children,
}: {
  params: Promise<{ slug: string }>
  children: React.ReactNode
}) {
  await connection()
  const { slug } = await params

  // 1. Check if user is a student attempting to access faculty portal
  let erpSession = null
  try {
    erpSession = await getSession()
  } catch (error) {
    if (error instanceof ForbiddenError) {
      redirect("/login?error=institution_inactive")
    }
    throw error
  }
  if (erpSession && erpSession.role === "STUDENT") {
    redirect("/dashboard")
  }

  // 2. Resolve teacher session
  const teacherSession = await getTeacherSession(slug)

  if (!teacherSession) {
    redirect(`/login?from=${encodeURIComponent(`/campus/${slug}/teacher`)}&error=unauthorized`)
  }

  const institutionName = teacherSession.institution?.name || formatInstitutionName(slug)
  const initialBranding = await resolvePortalBrandingSnapshot({
    userId: teacherSession.user.id,
    email: teacherSession.profile.email,
    role: "TEACHER",
    fullName: teacherSession.profile.fullName,
    institutionId: teacherSession.institution.id,
    institutionName,
    institutionCode: teacherSession.institution.code,
    institutionSlug: teacherSession.institution.slug,
  })
  const activeRole: TeacherRole = teacherSession.activeRole || "teacher"
  const availableRoles: TeacherRole[] = teacherSession.availableRoles || ["teacher"]

  const userContext = {
    name: teacherSession.profile.fullName,
    email: teacherSession.profile.email,
    role: teacherSession.profile.designation,
    initials: getInitials(teacherSession.profile.fullName),
    employeeId: teacherSession.profile.employeeCode,
    department: teacherSession.profile.departmentName,
    homeroomClass: teacherSession.profile.classTeacherOf,
  }

  const academicYearsList = teacherSession.academicYears?.length
    ? teacherSession.academicYears.map((ay) => ay.name)
    : ["2026-27", "2025-26", "2024-25"]
  const initialAcademicYear =
    teacherSession.currentAcademicYear?.name || academicYearsList[0] || "2026-27"

  return (
    <TeacherPortalShell
      slug={slug}
      institutionName={institutionName}
      initialRole={activeRole}
      availableRoles={availableRoles}
      academicYears={academicYearsList}
      initialAcademicYear={initialAcademicYear}
      user={userContext}
      initialBranding={initialBranding}
    >
      {children}
    </TeacherPortalShell>
  )
}

export default function TeacherLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>
  children: React.ReactNode
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#EEF1F5] p-6">
          <div className="w-full max-w-md">
            <LoadingState
              title="Loading Campus Workspace"
              description="Authenticating session and preparing workspace..."
            />
          </div>
        </div>
      }
    >
      <TeacherLayoutResolver params={params}>{children}</TeacherLayoutResolver>
    </Suspense>
  )
}
