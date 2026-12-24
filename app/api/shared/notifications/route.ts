import { NextRequest, NextResponse } from "next/server";
import { requireAuth, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { getTeacherSession } from "@/lib/auth/teacher-session";
import type { TeacherRole } from "@/lib/auth/roles";
import {
  doesNotificationMatchTeacherRole,
  isTeacherBellExcludedNotification,
  resolveTeacherNotificationAction,
} from "@/lib/notifications/teacher-role-filter";
import { getUserNotifications, markNotificationAsRead } from "@/lib/services/notification.service";
import { isSchoolInstitutionId, requireSchoolInstitution } from "@/lib/security/school-gate";
import db from "@/lib/db";

function resolveNotificationAction(
  role: string,
  category?: string | null,
  title?: string | null,
  institutionSlug?: string,
  teacherWorkspaceRole?: TeacherRole | null,
  isSchool?: boolean,
): { actionUrl: string | null; actionLabel: string | null } {
  const normRole = (role || "").toUpperCase();
  const normCategory = (category || "").toUpperCase();
  const normTitle = (title || "").toLowerCase();

  if (normCategory === "SYSTEM" && title === "New Subscription Plan Assigned") {
    return { actionUrl: "/admin/subscriptions", actionLabel: "Review subscription details" };
  }

  if (normCategory === "ANNOUNCEMENT") {
    if (normRole === "STUDENT") return { actionUrl: "/dashboard", actionLabel: "View Announcement" };
    if (normRole === "PARENT" || normRole === "GUARDIAN") return { actionUrl: "/parent/dashboard", actionLabel: "View Announcement" };
    if (normRole === "TEACHER" && institutionSlug) return { actionUrl: `/campus/${encodeURIComponent(institutionSlug)}/teacher/communication`, actionLabel: "View Announcement" };
    return { actionUrl: "/admin/communication", actionLabel: "View Announcement" };
  }

  if (normRole === "TEACHER" && institutionSlug) {
    return resolveTeacherNotificationAction(category, title, institutionSlug, teacherWorkspaceRole, { isSchool });
  }

  if (normRole === "STUDENT") {
    switch (normCategory) {
      case "FEE":
        return { actionUrl: "/student/fees", actionLabel: "View Fee Account" };
      case "EXAMINATION":
        return {
          actionUrl: "/student/examinations",
          actionLabel: normTitle.includes("report card") ? "View Report Card" : "View Examinations",
        };
      case "EVENT":
        return { actionUrl: "/student/campus-services", actionLabel: "View Campus Events" };
      case "ACADEMIC":
        if (normTitle.includes("mentoring")) {
          return { actionUrl: "/student/mentoring", actionLabel: "View Mentoring Session" };
        }
        if (normTitle.includes("quiz")) {
          return { actionUrl: "/student/lms?tab=QUIZZES", actionLabel: "Play Quiz in LMS" };
        }
        if (normTitle.includes("assignment")) {
          return { actionUrl: "/student/lms?tab=ASSIGNMENTS", actionLabel: "Open Assignment in LMS" };
        }
        if (
          normTitle.includes("study material") ||
          normTitle.includes("learning material") ||
          normTitle.includes("material")
        ) {
          return { actionUrl: "/student/lms?tab=MATERIALS", actionLabel: "View Study Material" };
        }
        if (normTitle.includes("internal assessment") || normTitle.includes("assessment")) {
          return { actionUrl: "/student/assessments", actionLabel: "View Internal Assessments" };
        }
        if (normTitle.includes("leave") || normTitle.includes("attendance")) {
          return { actionUrl: "/student/attendance", actionLabel: "View Attendance" };
        }
        return { actionUrl: "/student/dashboard", actionLabel: "View Dashboard" };
      case "SYSTEM":
        if (normTitle.includes("hostel")) {
          return { actionUrl: "/student/campus-services", actionLabel: "View Hostel Allocation" };
        }
        if (normTitle.includes("booking") || normTitle.includes("elective")) {
          return { actionUrl: "/student/campus-services", actionLabel: "View Campus Services" };
        }
        if (normTitle.includes("feedback") || normTitle.includes("inquiry")) {
          return { actionUrl: "/student/feedback", actionLabel: "View Feedback" };
        }
        if (normTitle.includes("profile")) {
          return { actionUrl: "/student/profile", actionLabel: "View Profile" };
        }
        return { actionUrl: "/student/dashboard", actionLabel: "View Dashboard" };
      default:
        return { actionUrl: "/student/dashboard", actionLabel: "View Dashboard" };
    }
  }

  if (normRole === "PARENT" || normRole === "GUARDIAN") {
    switch (normCategory) {
      case "FEE":
        return { actionUrl: "/parent/fees", actionLabel: "View Fee Invoices" };
      case "EXAMINATION":
        return {
          actionUrl: "/parent/results",
          actionLabel: normTitle.includes("report card") ? "View Report Card" : "View Results",
        };
      case "ACADEMIC":
        if (normTitle.includes("leave") || normTitle.includes("attendance")) {
          return { actionUrl: "/parent/attendance", actionLabel: "View Child Attendance" };
        }
        if (normTitle.includes("internal assessment") || normTitle.includes("assessment")) {
          return { actionUrl: "/parent/results", actionLabel: "View Assessments & Results" };
        }
        return { actionUrl: "/parent/dashboard", actionLabel: "View Dashboard" };
      case "SYSTEM":
        if (normTitle.includes("hostel")) {
          return { actionUrl: "/parent/dashboard", actionLabel: "View Hostel Allocation" };
        }
        return { actionUrl: "/parent/dashboard", actionLabel: "View Dashboard" };
      default:
        return { actionUrl: null, actionLabel: null };
    }
  }

  return { actionUrl: null, actionLabel: null };
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    if (!session || !session.userId) {
      return NextResponse.json({ success: true, data: [] });
    }
    const institutionSlug = session.role === "TEACHER"
      ? (await db.institution.findUnique({ where: { id: session.institutionId }, select: { slug: true, code: true } }).then((inst) => inst?.slug || inst?.code || session.institutionId)) ?? undefined
      : undefined;

    let activeTeacherRole: TeacherRole | null = null;
    if (session.role === "TEACHER" && institutionSlug) {
      const teacherSession = await getTeacherSession(institutionSlug, { req }).catch(() => null);
      const requestedRole = req.nextUrl.searchParams.get("teacherRole") as TeacherRole | null;
      if (
        requestedRole &&
        ["teacher", "class_teacher", "hod"].includes(requestedRole) &&
        teacherSession?.availableRoles?.includes(requestedRole)
      ) {
        activeTeacherRole = requestedRole;
      } else {
        activeTeacherRole = teacherSession?.activeRole || "teacher";
      }
    }

    const [notifications, isSchool] = await Promise.all([
      getUserNotifications(session.userId, session.institutionId),
      isSchoolInstitutionId(session.institutionId),
    ]);
    const filteredNotifications = (notifications || []).filter((n) => {
      if (isTeacherBellExcludedNotification(session.role, n.notification, { isSchool })) return false;
      if (session.role === "TEACHER" && activeTeacherRole) {
        return doesNotificationMatchTeacherRole(activeTeacherRole, n.notification, { isSchool });
      }
      return true;
    });

    return NextResponse.json({
      success: true,
      data: filteredNotifications.map((n) => {
        const action = resolveNotificationAction(
          session.role,
          n.notification?.category,
          n.notification?.title,
          institutionSlug,
          activeTeacherRole,
          isSchool,
        );
        return {
          id: n.id,
          title: n.notification?.title || "",
          message: n.notification?.message || "",
          category: n.notification?.category || "SYSTEM",
          ...(isSchool
            ? {
                isEmergency: Boolean((n.notification as any)?.isEmergency),
                requiresAcknowledgement: Boolean((n.notification as any)?.requiresAcknowledgement),
                acknowledgedAt: (n as any).acknowledgedAt || null,
                acknowledgementNote: (n as any).acknowledgementNote || null,
              }
            : {}),
          actionUrl: action.actionUrl,
          actionLabel: action.actionLabel,
          isRead: n.isRead,
          createdAt: n.notification?.createdAt,
        };
      }),
    });
  } catch (err: any) {
    if (err instanceof UnauthorizedError || err?.name === "UnauthorizedError" || err?.status === 401) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (err instanceof ForbiddenError || err?.name === "ForbiddenError" || err?.status === 403) {
      return NextResponse.json({ success: false, error: err.message }, { status: 403 });
    }
    console.error("[Notifications GET] Error:", err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const body = await req.json();
    const { notificationRecipientId, markAll, action, acknowledgementNote, teacherRole: bodyTeacherRole } = body;

    if (markAll) {
      const db = (await import("@/lib/db")).default;
      if (session.role === "TEACHER") {
        const instSlug =
          (await db.institution
            .findUnique({ where: { id: session.institutionId }, select: { slug: true, code: true } })
            .then((inst) => inst?.slug || inst?.code || session.institutionId)) ?? undefined;
        const teacherSession = instSlug ? await getTeacherSession(instSlug, { req }).catch(() => null) : null;
        const activeTeacherRole: TeacherRole =
          bodyTeacherRole &&
          ["teacher", "class_teacher", "hod"].includes(bodyTeacherRole) &&
          teacherSession?.availableRoles?.includes(bodyTeacherRole)
            ? (bodyTeacherRole as TeacherRole)
            : teacherSession?.activeRole || "teacher";

        const [isSchool, unreadRows] = await Promise.all([
          isSchoolInstitutionId(session.institutionId),
          db.notificationRecipient.findMany({
            where: {
              userId: session.userId,
              notification: { institutionId: session.institutionId },
              isRead: false,
            },
            select: {
              id: true,
              notification: {
                select: {
                  category: true,
                  audienceRole: true,
                  title: true,
                  message: true,
                },
              },
            },
          }),
        ]);
        const targetIds = unreadRows
          .filter((r) => doesNotificationMatchTeacherRole(activeTeacherRole, r.notification, { isSchool }))
          .map((r) => r.id);

        if (targetIds.length > 0) {
          await db.notificationRecipient.updateMany({
            where: {
              id: { in: targetIds },
              userId: session.userId,
              notification: { institutionId: session.institutionId },
            },
            data: {
              isRead: true,
              readAt: new Date(),
            },
          });
        }
      } else {
        await db.notificationRecipient.updateMany({
          where: {
            userId: session.userId,
            notification: { institutionId: session.institutionId },
            isRead: false,
          },
          data: {
            isRead: true,
            readAt: new Date(),
          },
        });
      }
      return NextResponse.json({
        success: true,
        message: "All notifications marked as read.",
      });
    }

    if (!notificationRecipientId) {
      return NextResponse.json({ success: false, error: "Recipient ID required" }, { status: 400 });
    }

    if (String(action || "").toUpperCase() === "ACKNOWLEDGE") {
      await requireSchoolInstitution(session.institutionId, "Notice acknowledgement");
      const db = (await import("@/lib/db")).default;
      const now = new Date();
      const res = await db.notificationRecipient.updateMany({
        where: {
          id: notificationRecipientId,
          userId: session.userId,
          notification: { institutionId: session.institutionId },
        },
        data: {
          isRead: true,
          readAt: now,
          acknowledgedAt: now,
          acknowledgementNote:
            typeof acknowledgementNote === "string" ? acknowledgementNote.trim() : null,
        },
      });
      if (res.count === 0) {
        return NextResponse.json(
          { success: false, error: "Notification recipient not found." },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        message: "Emergency notice acknowledged.",
      });
    }

    await markNotificationAsRead(notificationRecipientId, session.userId, session.institutionId);

    return NextResponse.json({
      success: true,
      message: "Notification marked as read.",
    });
  } catch (err: any) {
    if (err instanceof UnauthorizedError || err?.name === "UnauthorizedError" || err?.status === 401) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (err instanceof ForbiddenError || err?.name === "ForbiddenError" || err?.status === 403) {
      return NextResponse.json({ success: false, error: err.message }, { status: 403 });
    }
    console.error("[Notifications POST] Error:", err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || "Internal server error" }, { status: 500 });
  }
}
