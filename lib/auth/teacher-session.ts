import crypto from "crypto"
import { cache } from "react"
import { cookies } from "next/headers"
import { NextRequest } from "next/server"
import { SignJWT, jwtVerify } from "jose"
import { createClient } from "@/lib/supabase/server"
import { prisma } from "@/lib/prisma"
import db from "@/lib/db"
import { getSession } from "@/lib/auth/session"
import { getAuthJwtKey } from "@/lib/auth/jwt-secret"
import type { Institution, AcademicYear, Teacher, User } from "@prisma/client"
import type { User as SupabaseUser } from "@supabase/supabase-js"
import type { Institution as CommonInstitution, AcademicYear as CommonAcademicYear, TenantContext } from "@/types/common"
import type { TeacherProfile } from "@/types/teacher"
import {
  type TeacherRole,
  DETERMINISTIC_TEST_ACCOUNTS,
  findDeterministicAccount,
} from "./roles"
import { resolveTeacherAssignmentsFromDb } from "@/lib/security/tenant-context"
import { isInstitutionOperational } from "@/lib/services/institution-lifecycle"
import { setBoundedMap } from "@/lib/cache/bounded-cache"

type institutions = Institution
type academic_years = AcademicYear
type teachers = Teacher
type users = User

export const TEACHER_AUTH_COOKIE = "sst_teacher_session"

export interface TeacherSessionPayload {
  userId: string
  teacherId: string
  institutionId: string
  institutionSlug: string
  email: string
  fullName: string
  employeeId: string
  designation: string
  department: string
  homeroomClass?: string
  activeRole: TeacherRole
  availableRoles: TeacherRole[]
  issuedAt: number
  expiresAt: number
  lastActivity: number
}

export interface TeacherSession {
  institution: institutions
  user: users
  teacher: teachers
  academicYears: academic_years[]
  currentAcademicYear: academic_years | null
  profile: TeacherProfile
  tenantContext: TenantContext
  supabaseUser?: SupabaseUser | null
  isDemoFallback?: boolean
  activeRole: TeacherRole
  availableRoles: TeacherRole[]
  sessionPayload?: TeacherSessionPayload
}

export type TeacherAuthErrorCode =
  | "TENANT_NOT_FOUND"
  | "UNAUTHENTICATED"
  | "USER_NOT_FOUND"
  | "USER_INACTIVE"
  | "NOT_A_TEACHER"
  | "TEACHER_RECORD_NOT_FOUND"
  | "FORBIDDEN"
  | "TENANT_MISMATCH"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "CONFLICT"

export class TeacherAuthError extends Error {
  constructor(
    message: string,
    public code: TeacherAuthErrorCode,
    public status: number = 401
  ) {
    super(message)
    this.name = "TeacherAuthError"
  }
}

/**
 * Sign a secure teacher session JWT
 */
export async function signTeacherSession(payload: TeacherSessionPayload): Promise<string> {
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getAuthJwtKey())
}

/**
 * Verify teacher session JWT
 */
export async function verifyTeacherSession(
  token: string,
  options?: { skipOperationalCheck?: boolean }
): Promise<TeacherSessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getAuthJwtKey(), {
      algorithms: ["HS256"],
    })
    if (
      payload.purpose !== undefined ||
      typeof payload.userId !== "string" ||
      typeof payload.teacherId !== "string" ||
      typeof payload.institutionId !== "string" ||
      typeof payload.institutionSlug !== "string" ||
      typeof payload.activeRole !== "string"
    ) {
      return null
    }
    const session = payload as unknown as TeacherSessionPayload
    if (
      !options?.skipOperationalCheck &&
      (!session.institutionId || !(await isInstitutionOperational(session.institutionId)))
    ) {
      return null
    }
    return session
  } catch {
    return null
  }
}

/**
 * Computes sha256 hash of a session token for secure database storage and lookup
 */
export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex")
}

/**
 * Creates a server session record in the PostgreSQL teacher_portal_sessions table
 */
export async function createDbSessionRecord(params: {
  id?: string
  tokenHash: string
  userId: string
  institutionId: string
  activeRole: TeacherRole
  expiresAt: Date
}): Promise<string> {
  const sessionId = params.id || crypto.randomUUID()
  try {
    await (db as any).teacherPortalSession.create({
      data: {
        id: sessionId,
        tokenHash: params.tokenHash,
        userId: params.userId,
        institutionId: params.institutionId,
        activeRole: params.activeRole,
        expiresAt: params.expiresAt,
      },
    })
  } catch {
    await db.$executeRaw`
      INSERT INTO teacher_portal_sessions (
        id,
        token_hash,
        user_id,
        institution_id,
        active_role,
        expires_at,
        created_at,
        updated_at
      ) VALUES (
        ${sessionId},
        ${params.tokenHash},
        ${params.userId},
        ${params.institutionId},
        ${params.activeRole},
        ${params.expiresAt},
        NOW(),
        NOW()
      )
    `
  }
  return sessionId
}

/**
 * Marks a teacher portal session as revoked in PostgreSQL
 */
export async function revokeDbSession(tokenOrHash: string): Promise<void> {
  const isHash = tokenOrHash.length === 64 && /^[0-9a-f]{64}$/i.test(tokenOrHash)
  const tokenHash = isHash ? tokenOrHash : hashSessionToken(tokenOrHash)
  try {
    await (db as any).teacherPortalSession.updateMany({
      where: { tokenHash },
      data: { revokedAt: new Date() },
    })
  } catch {
    await db.$executeRaw`
      UPDATE teacher_portal_sessions
      SET revoked_at = NOW(), updated_at = NOW()
      WHERE token_hash = ${tokenHash}
    `
  }
}

/**
 * Reads the raw session token from cookies or request
 */
export async function getTeacherSessionToken(req?: NextRequest): Promise<string | undefined> {
  if (req) {
    const cookieVal = req.cookies.get(TEACHER_AUTH_COOKIE)?.value
    if (cookieVal) return cookieVal

    const rawCookie = req.headers.get("cookie")
    if (rawCookie) {
      const match = rawCookie.match(new RegExp(`(?:^|; )${TEACHER_AUTH_COOKIE}=([^;]*)`))
      if (match) return decodeURIComponent(match[1])
    }
  }

  if (process.env.TEST_TEACHER_SESSION_TOKEN && process.env.NODE_ENV !== "production") {
    return process.env.TEST_TEACHER_SESSION_TOKEN
  }

  try {
    const cookieStore = await cookies()
    return cookieStore.get(TEACHER_AUTH_COOKIE)?.value
  } catch {
    return undefined
  }
}

/**
 * Maps database institution record to the frontend TenantContext Institution model.
 */
export function mapDbInstitutionToCommon(inst: institutions): CommonInstitution {
  return {
    id: inst.id,
    name: inst.name,
    slug: (inst.code || inst.slug || "institution").toLowerCase(),
    type: "school",
    code: inst.code ?? undefined,
    city: inst.address?.includes(",") ? inst.address.split(",").slice(-2)[0]?.trim() : "Bengaluru",
    state: "Karnataka",
    boardOrUniversity: "CBSE",
    logoUrl: inst.logoUrl ?? undefined,
  }
}

/**
 * Maps database academic_years record to the frontend AcademicYear model.
 */
export function mapDbAcademicYearToCommon(ay: academic_years): CommonAcademicYear {
  return {
    id: ay.id,
    institutionId: ay.institutionId,
    name: ay.name,
    isCurrent: ay.isCurrent,
    startDate: ay.startDate.toISOString().split("T")[0],
    endDate: ay.endDate.toISOString().split("T")[0],
  }
}

/**
 * Maps database teacher + user records to the frontend TeacherProfile model.
 */
export function mapDbTeacherToProfile(
  teacher: teachers,
  user: users,
  options?: {
    isClassTeacher?: boolean
    classTeacherOf?: string
    subjectsHandled?: string[]
  }
): TeacherProfile {
  const deptCode = teacher.department
    ? `dept-${teacher.department.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
    : "dept-general"

  return {
    id: teacher.id,
    institutionId: teacher.institutionId,
    employeeCode: teacher.employeeId,
    fullName: user.fullName || (user as any).name || "Faculty Member",
    email: user.email,
    phone: user.phone || "",
    photoUrl: user.avatarUrl ?? undefined,
    designation: teacher.designation,
    departmentId: deptCode,
    departmentName: teacher.department ? `Department of ${teacher.department}` : "General Department",
    qualification: (teacher as any).qualification || "Not provided",
    specialization: (teacher as any).specialization || "",
    experienceYears: (teacher as any).experienceYears ?? 0,
    joiningDate: teacher.createdAt ? new Date(teacher.createdAt).toISOString().split("T")[0] : "",
    isClassTeacher: options?.isClassTeacher ?? false,
    classTeacherOf: options?.classTeacherOf,
    subjectsHandled: options?.subjectsHandled ?? [],
    officeRoom: (teacher as any).officeRoom || "",
    bio: (teacher as any).bio || "",
    status: user.isActive ? "active" : "inactive",
  }
}

// In-memory caches for fast tenant resolution and zero pool churn
const institutionCache = new Map<string, { inst: institutions; timestamp: number }>()
const inFlightInstitutions = new Map<string, Promise<institutions | null>>()
const academicYearsCache = new Map<string, { years: any[]; timestamp: number }>()
const teacherSessionCache = new Map<string, { session: TeacherSession; timestamp: number }>()
const inFlightTeacherSessions = new Map<string, Promise<TeacherSession | null>>()
const TEACHER_SESSION_CACHE_TTL_MS = 30_000

export function invalidateTeacherSessionCache(institutionId?: string): void {
  if (!institutionId) {
    teacherSessionCache.clear()
    return
  }
  const prefix = `${institutionId}:`
  for (const key of teacherSessionCache.keys()) {
    if (key.startsWith(prefix)) {
      teacherSessionCache.delete(key)
    }
  }
}

/**
 * Resolves an active institution from the database by slug or institution code / id.
 */
export async function resolveInstitution(slug: string): Promise<institutions | null> {
  if (!slug) return null

  const trimmed = slug.trim()
  const lower = trimmed.toLowerCase()

  const cached = institutionCache.get(lower)
  if (cached && Date.now() - cached.timestamp < 300_000) {
    return cached.inst
  }

  if (inFlightInstitutions.has(lower)) {
    return inFlightInstitutions.get(lower)!
  }

  const promise = (async () => {
    try {
      const searchTerms = [trimmed, trimmed.toLowerCase(), trimmed.toUpperCase()]
      if (lower === "vidyaniketan" || lower === "demo-school") {
        searchTerms.push("demo-school", "vidyaniketan", "inst_demo_school")
      }
      const inst = await prisma.institutions.findFirst({
        where: {
          OR: [
            ...searchTerms.map(t => ({ code: t })),
            ...searchTerms.map(t => ({ id: t })),
            ...searchTerms.map(t => ({ slug: t })),
          ],
          isActive: true,
        },
      })
      if (inst) {
        const entry = { inst, timestamp: Date.now() }
        const isExpiredInst = (v: { timestamp: number }, now: number) => now - v.timestamp >= 300_000
        setBoundedMap(institutionCache, lower, entry, 500, isExpiredInst)
        setBoundedMap(institutionCache, inst.id.toLowerCase(), entry, 500, isExpiredInst)
        if (inst.code) setBoundedMap(institutionCache, inst.code.toLowerCase(), entry, 500, isExpiredInst)
        if (inst.slug) setBoundedMap(institutionCache, inst.slug.toLowerCase(), entry, 500, isExpiredInst)
      }
      return inst
    } catch (err) {
      console.warn("[resolveInstitution] DB error:", err)
      return cached?.inst ?? null
    } finally {
      inFlightInstitutions.delete(lower)
    }
  })()

  inFlightInstitutions.set(lower, promise)
  return promise
}

/**
 * Resolves the full TenantContext for an institution, including its academic years.
 * Throws TeacherAuthError if the institution cannot be found.
 */
export async function getTenantContext(slug: string): Promise<TenantContext> {
  const institution = await resolveInstitution(slug)
  if (!institution) {
    throw new TeacherAuthError(
      `Institution with slug '${slug}' not found or is currently inactive.`,
      "TENANT_NOT_FOUND",
      404
    )
  }

  const cachedAY = academicYearsCache.get(institution.id)
  let dbYears: any[] = []
  if (cachedAY && Date.now() - cachedAY.timestamp < 300_000) {
    dbYears = cachedAY.years
  } else {
    try {
      dbYears = await prisma.academic_years.findMany({
        where: { institutionId: institution.id },
        orderBy: { startDate: "desc" },
      })
      setBoundedMap(academicYearsCache, institution.id, { years: dbYears, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= 300_000)
    } catch (err) {
      console.warn("[getTenantContext] AY query error:", err)
      dbYears = cachedAY?.years ?? []
    }
  }

  const academicYears = dbYears.map(mapDbAcademicYearToCommon)
  const currentAcademicYear =
    academicYears.find((y: CommonAcademicYear) => y.isCurrent) ??
    academicYears[0] ?? {
      id: "ay-default",
      institutionId: institution.id,
      name: "2026-27",
      isCurrent: true,
      startDate: "2026-06-01",
      endDate: "2027-03-31",
    }

  return {
    institution: mapDbInstitutionToCommon(institution),
    academicYears,
    currentAcademicYear,
  }
}

/**
 * Retrieves the currently authenticated Supabase Auth user via server cookies.
 */
export async function getAuthenticatedUser(): Promise<SupabaseUser | null> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return null
    }

    return user
  } catch {
    return null
  }
}

export interface TeacherSessionOptions {
  req?: NextRequest
}

async function getCachedAcademicYears(institutionId: string): Promise<any[]> {
  const cachedAY = academicYearsCache.get(institutionId)
  if (cachedAY && Date.now() - cachedAY.timestamp < 300_000) {
    return cachedAY.years
  }
  try {
    const dbYears = await prisma.academic_years.findMany({
      where: { institutionId },
      orderBy: { startDate: "desc" },
    })
    setBoundedMap(
      academicYearsCache,
      institutionId,
      { years: dbYears, timestamp: Date.now() },
      500,
      (v, now) => now - v.timestamp >= 300_000
    )
    return dbYears
  } catch (err) {
    console.warn("[getTeacherSession] AY query error:", err)
    return cachedAY?.years ?? []
  }
}

function buildTenantContextFromYears(institution: institutions, dbYears: any[]) {
  const currentAcademicYear = dbYears.find((y: any) => y.isCurrent) ?? dbYears[0] ?? null
  const academicYearsCommon = dbYears.map(mapDbAcademicYearToCommon)
  const currentAcademicYearCommon = currentAcademicYear
    ? mapDbAcademicYearToCommon(currentAcademicYear)
    : {
        id: "ay-default",
        institutionId: institution.id,
        name: "2026-27",
        isCurrent: true,
      }

  const tenantContext: TenantContext = {
    institution: mapDbInstitutionToCommon(institution),
    academicYears: academicYearsCommon,
    currentAcademicYear: currentAcademicYearCommon,
  }

  return { currentAcademicYear, tenantContext }
}

/**
 * Resolves tenant and authenticated teacher session.
 * 1. Resolves institution by slug
 * 2. Checks short-TTL session cache (after verifying cached operational status)
 * 3. Reads & verifies `sst_teacher_session` cookie against JWT & DB session table
 * 4. Checks tenant alignment
 * 5. Loads DB user & teacher records + assignments
 * NO silent login or allowDemoFallback permitted in any environment.
 */
async function resolveTeacherSessionInternal(
  slug: string,
  options: TeacherSessionOptions = {}
): Promise<TeacherSession | null> {
  const institution = await resolveInstitution(slug)
  if (!institution) {
    return null
  }

  // 1. Check primary teacher session cookie (sst_teacher_session)
  const teacherToken = await getTeacherSessionToken(options.req)
  if (teacherToken) {
    const sessionCacheKey = `${institution.id}:${teacherToken}`
    const cachedSession = teacherSessionCache.get(sessionCacheKey)
    if (cachedSession && Date.now() - cachedSession.timestamp < TEACHER_SESSION_CACHE_TTL_MS) {
      if (!(await isInstitutionOperational(institution.id))) {
        teacherSessionCache.delete(sessionCacheKey)
        return null
      }
      return cachedSession.session
    }

    const existingInFlight = inFlightTeacherSessions.get(sessionCacheKey)
    if (existingInFlight) {
      return existingInFlight
    }

    const resolveTokenSession = (async (): Promise<TeacherSession | null> => {
      try {
        const payload = await verifyTeacherSession(teacherToken, { skipOperationalCheck: true })
        if (!payload) return null

        // Validate that session institution strictly matches the requested campus institution
        if (payload.institutionId && payload.institutionId !== institution.id) {
          return null
        }

        const tokenHash = hashSessionToken(teacherToken)
        const [operational, dbYears, dbSessionRecord, preloadedUser, preloadedAssignments] = await Promise.all([
          isInstitutionOperational(institution.id),
          getCachedAcademicYears(institution.id),
          (async (): Promise<any> => {
            try {
              const sessionRecord = await (db as any).teacherPortalSession.findFirst({
                where: {
                  tokenHash,
                  revokedAt: null,
                  expiresAt: { gt: new Date() },
                },
                select: {
                  id: true,
                  userId: true,
                  institutionId: true,
                  activeRole: true,
                  expiresAt: true,
                  revokedAt: true,
                },
              })
              if (sessionRecord) {
                return {
                  id: sessionRecord.id,
                  user_id: sessionRecord.userId,
                  institution_id: sessionRecord.institutionId,
                  active_role: sessionRecord.activeRole,
                  expires_at: sessionRecord.expiresAt,
                  revoked_at: sessionRecord.revokedAt,
                }
              }
              return null
            } catch {
              try {
                const sessions: any[] = await db.$queryRaw`
                  SELECT id, user_id, institution_id, active_role, expires_at, revoked_at
                  FROM teacher_portal_sessions
                  WHERE token_hash = ${tokenHash}
                    AND institution_id = ${institution.id}
                    AND revoked_at IS NULL
                    AND expires_at > NOW()
                  LIMIT 1
                `
                return sessions[0] || null
              } catch (rawErr) {
                console.warn("[getTeacherSession] DB session lookup error:", rawErr)
                return null
              }
            }
          })(),
          payload.userId
            ? prisma.users
                .findFirst({
                  where: {
                    id: payload.userId,
                    isActive: true,
                  },
                  include: {
                    teacherProfile: true,
                  },
                })
                .catch((err: unknown) => {
                  console.warn("[getTeacherSession] User DB lookup error:", err)
                  return null
                })
            : Promise.resolve(null),
          payload.userId
            ? resolveTeacherAssignmentsFromDb(
                payload.teacherId || payload.userId,
                payload.userId,
                institution.id,
                payload.department,
                payload.designation
              ).catch(() => null)
            : Promise.resolve(null),
        ])

        if (!operational) {
          return null
        }

        // If token is revoked or not found in teacher_portal_sessions, reject immediately
        if (!dbSessionRecord) {
          return null
        }

        if (dbSessionRecord.institution_id && dbSessionRecord.institution_id !== institution.id) {
          return null
        }

        // Load user & teacher record from DB (reuses concurrent query when userId matches)
        let user: any =
          preloadedUser && dbSessionRecord.user_id === payload.userId
            ? preloadedUser
            : null
        if (!user && dbSessionRecord.user_id) {
          try {
            user = await prisma.users.findFirst({
              where: {
                id: dbSessionRecord.user_id,
                isActive: true,
              },
              include: {
                teacherProfile: true,
              },
            })
          } catch (err) {
            console.warn("[getTeacherSession] User DB lookup error:", err)
          }
        }

        if (!user || !user.isActive || (user.institutionId && user.institutionId !== institution.id)) {
          return null
        }

        // TSEC-19: Gate deterministic test accounts to non-production environments only
        const isDevOrTest = process.env.NODE_ENV !== "production"
        const testAccount = isDevOrTest
          ? findDeterministicAccount(user.email) || findDeterministicAccount(user.id)
          : null
        let teacherObj = (user as any)?.teacherProfile || (user as any)?.teachers
        if (!teacherObj && testAccount) {
          teacherObj = {
            id: payload.teacherId || `teacher_${user.id}`,
            institutionId: institution.id,
            userId: user.id,
            employeeId: testAccount.employeeId,
            department: testAccount.department,
            designation: testAccount.designation,
            createdAt: new Date(),
          }
        }

        if (!teacherObj && (user.role === "TEACHER" || user.role === "HOD")) {
          try {
            teacherObj = await prisma.teachers.findFirst({
              where: { userId: user.id },
            })
            // TSEC-18: Do not mutate DB by manufacturing staff records during read session resolution.
            if (!teacherObj) {
              teacherObj = {
                id: payload.teacherId || `teacher_${user.id}`,
                userId: user.id,
                institutionId: user.institutionId || institution.id,
                employeeId: user.id.slice(0, 10).toUpperCase(),
                department: "General",
                designation: user.role === "HOD" ? "Head of Department" : "Faculty Member",
                createdAt: new Date(),
              }
            }
          } catch (err) {
            console.warn("[getTeacherSession] Dynamic teacher profile resolution:", err)
          }
        }

        const resolvedTeacherId = teacherObj?.id || user.id
        const dbAssignments =
          preloadedAssignments &&
          dbSessionRecord.user_id === payload.userId &&
          resolvedTeacherId === (payload.teacherId || payload.userId)
            ? preloadedAssignments
            : await resolveTeacherAssignmentsFromDb(
                resolvedTeacherId,
                user.id,
                institution.id,
                teacherObj?.department,
                teacherObj?.designation
              )
        const availableRoles: TeacherRole[] = testAccount?.roles || dbAssignments.roles
        const homeroomClass = testAccount?.homeroomClass || dbAssignments.homeroomClass
        let activeRole = (dbSessionRecord.active_role as TeacherRole) || payload.activeRole || "teacher"
        if (!availableRoles.includes(activeRole)) {
          activeRole = "teacher"
        }

        if (teacherObj) {
          const { currentAcademicYear, tenantContext } = buildTenantContextFromYears(institution, dbYears)
          const profile = mapDbTeacherToProfile(teacherObj, user, {
            isClassTeacher: availableRoles.includes("class_teacher"),
            classTeacherOf: homeroomClass,
          })

          const resolvedSession: TeacherSession = {
            institution,
            user,
            teacher: teacherObj,
            academicYears: dbYears,
            currentAcademicYear,
            profile,
            tenantContext,
            supabaseUser: null,
            isDemoFallback: false,
            activeRole,
            availableRoles,
            sessionPayload: payload,
          }
          setBoundedMap(
            teacherSessionCache,
            sessionCacheKey,
            { session: resolvedSession, timestamp: Date.now() },
            2000,
            (v, now) => now - v.timestamp >= TEACHER_SESSION_CACHE_TTL_MS
          )
          return resolvedSession
        }

        return null
      } finally {
        inFlightTeacherSessions.delete(sessionCacheKey)
      }
    })()

    inFlightTeacherSessions.set(sessionCacheKey, resolveTokenSession)
    const tokenResult = await resolveTokenSession
    if (tokenResult) {
      return tokenResult
    }
  }

  // 2. Check general ERP session (sst_session / erp_session)
  const erpSession = await getSession(options.req)
  if (erpSession && (erpSession.role === "TEACHER" || (erpSession.role as string) === "HOD" || erpSession.role === "ADMIN" || erpSession.role === "SUPER_ADMIN")) {
    if (erpSession.role !== "SUPER_ADMIN" && erpSession.institutionId && erpSession.institutionId !== institution.id) {
      return null
    }

    const erpCacheKey = `${institution.id}:erp:${erpSession.userId}:${erpSession.role}:${erpSession.passwordSig ?? ""}`
    const cachedErp = teacherSessionCache.get(erpCacheKey)
    if (cachedErp && Date.now() - cachedErp.timestamp < TEACHER_SESSION_CACHE_TTL_MS) {
      if (!(await isInstitutionOperational(institution.id))) {
        teacherSessionCache.delete(erpCacheKey)
        return null
      }
      return cachedErp.session
    }

    const existingErpFlight = inFlightTeacherSessions.get(erpCacheKey)
    if (existingErpFlight) {
      return existingErpFlight
    }

    const resolveErpSession = (async (): Promise<TeacherSession | null> => {
      try {
        const [operational, dbYears, user] = await Promise.all([
          isInstitutionOperational(institution.id),
          getCachedAcademicYears(institution.id),
          prisma.users.findFirst({
            where: {
              id: erpSession.userId,
              isActive: true,
            },
            include: {
              teacherProfile: true,
            },
          }),
        ])

        if (!operational || !user || !user.isActive) {
          return null
        }

        let teacherObj = (user as any)?.teacherProfile || (user as any)?.teachers
        if (!teacherObj && (user.role === "TEACHER" || user.role === "HOD" || erpSession.role === "TEACHER")) {
          try {
            teacherObj = await prisma.teachers.findFirst({
              where: { userId: user.id },
            })
            // TSEC-18: Never mutate DB during read session resolution
            if (!teacherObj) {
              teacherObj = {
                id: `teacher_${user.id}`,
                userId: user.id,
                institutionId: user.institutionId || institution.id,
                employeeId: user.id.slice(0, 10).toUpperCase(),
                department: "General",
                designation: user.role === "HOD" ? "Head of Department" : "Faculty Member",
                createdAt: new Date(),
              }
            }
          } catch (err) {
            console.warn("[getTeacherSession] Dynamic teacher profile resolution:", err)
          }
        }

        if (teacherObj) {
          const dbAssignments = await resolveTeacherAssignmentsFromDb(
            teacherObj.id || user.id,
            user.id,
            institution.id,
            teacherObj.department,
            teacherObj.designation
          )
          const isHod = user.role === "HOD" || dbAssignments.isHod
          const availableRoles: TeacherRole[] = dbAssignments.roles
          if (isHod && !availableRoles.includes("hod")) {
            availableRoles.push("hod")
          }
          const { currentAcademicYear, tenantContext } = buildTenantContextFromYears(institution, dbYears)
          const profile = mapDbTeacherToProfile(teacherObj, user, {
            isClassTeacher: availableRoles.includes("class_teacher"),
            classTeacherOf: dbAssignments.homeroomClass,
          })
          const resolvedSession: TeacherSession = {
            institution,
            user,
            teacher: teacherObj,
            academicYears: dbYears,
            currentAcademicYear,
            profile,
            tenantContext,
            supabaseUser: null,
            isDemoFallback: false,
            activeRole: isHod ? "hod" : "teacher",
            availableRoles,
          }
          setBoundedMap(
            teacherSessionCache,
            erpCacheKey,
            { session: resolvedSession, timestamp: Date.now() },
            2000,
            (v, now) => now - v.timestamp >= TEACHER_SESSION_CACHE_TTL_MS
          )
          return resolvedSession
        }

        return null
      } finally {
        inFlightTeacherSessions.delete(erpCacheKey)
      }
    })()

    inFlightTeacherSessions.set(erpCacheKey, resolveErpSession)
    return resolveErpSession
  }

  // No demo fallback. Unauthenticated requests return null.
  return null
}

const getCachedTeacherSessionBySlug = cache(async (slug: string): Promise<TeacherSession | null> => {
  return resolveTeacherSessionInternal(slug)
})

export async function getTeacherSession(
  slug: string,
  options: TeacherSessionOptions = {}
): Promise<TeacherSession | null> {
  if (!options.req) {
    return getCachedTeacherSessionBySlug(slug)
  }
  return resolveTeacherSessionInternal(slug, options)
}

/**
 * Strict version of getTeacherSession that throws TeacherAuthError if not authenticated
 * or if role authorization fails.
 */
export async function requireTeacherSession(
  slug: string,
  allowedRoles?: TeacherRole[],
  options: TeacherSessionOptions = {}
): Promise<TeacherSession> {
  const institution = await resolveInstitution(slug)
  if (!institution) {
    throw new TeacherAuthError(
      `Institution with slug '${slug}' not found.`,
      "TENANT_NOT_FOUND",
      404
    )
  }

  const session = await getTeacherSession(slug, options)
  if (!session) {
    throw new TeacherAuthError(
      `Authenticated teacher session required for campus '${slug}'.`,
      "UNAUTHENTICATED",
      401
    )
  }

  if (allowedRoles && allowedRoles.length > 0) {
    if (!allowedRoles.includes(session.activeRole)) {
      throw new TeacherAuthError(
        `Access forbidden: Active role '${session.activeRole}' is not authorized for this workspace. Required: ${allowedRoles.join(", ")}`,
        "FORBIDDEN",
        403
      )
    }
  }

  return session
}
