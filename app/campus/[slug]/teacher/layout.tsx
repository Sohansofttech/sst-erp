import { Suspense } from "react"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { isPortalPathAllowedForInstitution, isSchoolInstitution } from "@/lib/institution-type-config"
import { ForbiddenError, getSession } from "@/lib/auth/session"
import { getTeacherSession } from "@/lib/auth/teacher-session"
import { TeacherPortalShell } from "./teacher-portal-shell"
import { TEACHER_ROLE_CONFIGS, type TeacherRole } from "@/lib/auth/roles"
import { DEFAULT_INSTITUTION_THEME } from "@/lib/theme-utils"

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

  // 1 & 2. Check ERP session and teacher session in parallel
  let erpSession = null
  let teacherSession = null
  try {
    ;[erpSession, teacherSession] = await Promise.all([
      getSession(),
      getTeacherSession(slug),
    ])
  } catch (error) {
    if (error instanceof ForbiddenError) {
      redirect("/login?error=institution_inactive")
    }
    throw error
  }
  
  if (erpSession && erpSession.role === "STUDENT") {
    redirect("/dashboard")
  }

  if (!teacherSession) {
    redirect(`/login?from=${encodeURIComponent(`/campus/${slug}/teacher`)}&error=unauthorized`)
  }

  const hdrs = await headers()
  const pathname = hdrs.get("x-pathname") || ""
  if (
    pathname &&
    !isPortalPathAllowedForInstitution(teacherSession.institution?.type, pathname)
  ) {
    redirect(`/campus/${slug}/teacher`)
  }

  const activeRole: TeacherRole = teacherSession.activeRole || "teacher"
  const cleanPathname = pathname.split("?")[0].split("#")[0]
  if (isSchoolInstitution(teacherSession.institution?.type) && cleanPathname) {
    const isLibraryRoute = new RegExp(`^/campus/[^/]+/teacher/library(?:/|$)`).test(cleanPathname)
    const isWelfareRoute = new RegExp(`^/campus/[^/]+/teacher/welfare(?:/|$)`).test(cleanPathname)
    if (isLibraryRoute || (isWelfareRoute && activeRole !== "class_teacher")) {
      redirect(TEACHER_ROLE_CONFIGS[activeRole]?.landingPath(slug) || `/campus/${slug}/teacher`)
    }
  }

  const mustChangePassword = Boolean(
    erpSession?.mustChangePassword || (teacherSession.user as any)?.mustChangePassword
  )

  // Keep the authenticated shell independent from optional layout data queries.
  // The institution name is already part of the validated teacher session.
  const institutionName =
    teacherSession.institution.name || formatInstitutionName(slug)
  const availableRoles: TeacherRole[] = teacherSession.availableRoles || ["teacher"]

  const userContext = {
    name: teacherSession.profile.fullName,
    email: teacherSession.user.email,
    role: teacherSession.profile.designation,
    initials: getInitials(teacherSession.profile.fullName),
    photoUrl: teacherSession.user.avatarUrl?.trim() || undefined,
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
      institutionType={teacherSession.institution?.type ?? null}
      initialRole={activeRole}
      availableRoles={availableRoles}
      academicYears={academicYearsList}
      initialAcademicYear={initialAcademicYear}
      user={userContext}
      branding={{ logoUrl: null, themeConfig: DEFAULT_INSTITUTION_THEME }}
      initialMustChangePassword={mustChangePassword}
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
    <Suspense fallback={null}>
      <TeacherLayoutResolver params={params}>{children}</TeacherLayoutResolver>
    </Suspense>
  )
}
