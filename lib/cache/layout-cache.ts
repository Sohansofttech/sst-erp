"use server"

import { prisma } from "@/lib/prisma"
import { getTeacherSession, type TeacherSession } from "@/lib/auth/teacher-session"
import { getTeacherAssignedDivisions } from "@/lib/auth/teacher-divisions"
import { setBoundedMap } from "@/lib/cache/bounded-cache"

interface LayoutCacheEntry {
  branding: any
  unreadNotificationsCount: number
  pendingApprovalsCount: number
  divisions: any
  recentNotifications: any[]
  timestamp: number
}

interface LayoutCacheKey {
  institutionId: string
  userId: string
  teacherId: string
  slug: string
  activeCookieDivisionId: string | null
}

const layoutCache = new Map<string, LayoutCacheEntry>()
const inFlightLayout = new Map<string, Promise<LayoutCacheEntry>>()

const LAYOUT_CACHE_TTL_MS = 30_000

export async function invalidateTeacherLayoutCache(
  institutionId?: string,
  userId?: string
): Promise<void> {
  if (!institutionId && !userId) {
    layoutCache.clear()
    return
  }
  for (const key of layoutCache.keys()) {
    const [inst, usr] = key.split("|")
    if ((!institutionId || inst === institutionId) && (!userId || usr === userId)) {
      layoutCache.delete(key)
    }
  }
}

function makeCacheKey(data: LayoutCacheKey): string {
  return `${data.institutionId}|${data.userId}|${data.teacherId}|${data.slug}|${data.activeCookieDivisionId || "none"}`
}

export async function getLayoutData(
  slug: string,
  activeCookieDivisionId: string | null,
  resolvedTeacherSession?: TeacherSession | null
): Promise<{
  branding: any
  unreadNotificationsCount: number
  pendingApprovalsCount: number
  divisions: any
  recentNotifications: any[]
}> {
  const teacherSession = resolvedTeacherSession ?? (await getTeacherSession(slug))
  if (!teacherSession) {
    throw new Error("No teacher session")
  }

  const keyData: LayoutCacheKey = {
    institutionId: teacherSession.institution.id,
    userId: teacherSession.user.id,
    teacherId: teacherSession.teacher.id,
    slug,
    activeCookieDivisionId,
  }
  const cacheKey = makeCacheKey(keyData)
  const now = Date.now()

  const cached = layoutCache.get(cacheKey)
  if (cached && now - cached.timestamp < LAYOUT_CACHE_TTL_MS) {
    return {
      branding: cached.branding,
      unreadNotificationsCount: cached.unreadNotificationsCount,
      pendingApprovalsCount: cached.pendingApprovalsCount,
      divisions: cached.divisions,
      recentNotifications: cached.recentNotifications,
    }
  }

  if (inFlightLayout.has(cacheKey)) {
    const entry = await inFlightLayout.get(cacheKey)!
    return {
      branding: entry.branding,
      unreadNotificationsCount: entry.unreadNotificationsCount,
      pendingApprovalsCount: entry.pendingApprovalsCount,
      divisions: entry.divisions,
      recentNotifications: entry.recentNotifications,
    }
  }

  const promise = (async () => {
    const [
      branding,
      unreadNotificationsCount,
      pendingApprovalsCount,
      divisionData,
      recentNotificationRows,
    ] = await Promise.all([
      resolveInstitutionBranding(
        teacherSession.institution.id,
        teacherSession.institution.name || formatInstitutionName(slug)
      ),
      prisma.notificationRecipient
        .count({
          where: {
            userId: teacherSession.user.id,
            isRead: false,
            notification: { institutionId: teacherSession.institution.id },
          },
        })
        .catch(() => 0),
      prisma.approval_requests
        .count({
          where: {
            institutionId: teacherSession.institution.id,
            requestType: "STUDENT_LEAVE",
            status: "PENDING",
          },
        })
        .catch(() => 0),
      getTeacherAssignedDivisions({
        institutionId: teacherSession.institution.id,
        userId: teacherSession.user.id,
        teacherId: teacherSession.teacher.id,
        activeCookieDivisionId,
      }).catch(() => ({
        divisions: [],
        hasMultipleDivisions: false,
        activeDivisionId: null,
        activeDivision: null,
      })),
      prisma.notificationRecipient
        .findMany({
          where: {
            userId: teacherSession.user.id,
            notification: { institutionId: teacherSession.institution.id },
          },
          select: {
            id: true,
            isRead: true,
            notification: {
              select: {
                title: true,
                message: true,
                category: true,
                createdAt: true,
              },
            },
          },
          orderBy: { id: "desc" },
          take: 20,
        })
        .catch(() => []),
    ])

    const entry: LayoutCacheEntry = {
      branding,
      unreadNotificationsCount,
      pendingApprovalsCount,
      divisions: divisionData,
      recentNotifications: (recentNotificationRows as any[]).map((n) => ({
        id: n.id,
        title: n.notification?.title || "",
        message: n.notification?.message || "",
        category: n.notification?.category || "SYSTEM",
        actionUrl: null,
        actionLabel: null,
        isRead: Boolean(n.isRead),
        createdAt: n.notification?.createdAt
          ? new Date(n.notification.createdAt).toISOString()
          : new Date().toISOString(),
      })),
      timestamp: now,
    }

    setBoundedMap(layoutCache, cacheKey, entry, 500, (v, n) => n - v.timestamp >= LAYOUT_CACHE_TTL_MS)

    return entry
  })()

  inFlightLayout.set(cacheKey, promise)

  try {
    const entry = await promise
    return {
      branding: entry.branding,
      unreadNotificationsCount: entry.unreadNotificationsCount,
      pendingApprovalsCount: entry.pendingApprovalsCount,
      divisions: entry.divisions,
      recentNotifications: entry.recentNotifications,
    }
  } finally {
    inFlightLayout.delete(cacheKey)
  }
}

function formatInstitutionName(slug: string): string {
  if (slug === "demo-school") return "Vidya Niketan Public School"
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service"