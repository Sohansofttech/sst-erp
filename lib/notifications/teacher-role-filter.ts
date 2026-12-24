import type { TeacherRole } from "@/lib/auth/roles";

export type NotificationWorkspaceTarget = "teacher" | "class_teacher" | "hod";

export interface TeacherNotificationClassifierInput {
  category?: string | null;
  audienceRole?: string | null;
  title?: string | null;
  message?: string | null;
}

export interface TeacherNotificationFilterOptions {
  isSchool?: boolean;
}

function isLibraryNotification(notification?: TeacherNotificationClassifierInput | null): boolean {
  if (!notification) return false;
  const combined = `${notification.title || ""} ${notification.message || ""}`.toLowerCase();
  return /\blibrary\b|\bbook\s+(due|overdue|issue|issued|reserved|reservation|return)\b/.test(combined);
}

function isWelfareNotification(notification?: TeacherNotificationClassifierInput | null): boolean {
  if (!notification) return false;
  const combined = `${notification.title || ""} ${notification.message || ""}`.toLowerCase();
  return /\b(welfare|infirmary|health\s+incident|counselling|counseling|safeguarding)\b/.test(combined);
}

/**
 * Excludes parent/student-only notifications (including parent advisories) from all Teacher Portal bells,
 * and excludes removed School-Teacher Library notifications.
 */
export function isTeacherBellExcludedNotification(
  role: string,
  notification?: TeacherNotificationClassifierInput | null,
  options?: TeacherNotificationFilterOptions
): boolean {
  if ((role || "").toUpperCase() !== "TEACHER" || !notification) return false;
  const aud = (notification.audienceRole || "").toUpperCase();
  const cat = (notification.category || "").toUpperCase();
  const msg = (notification.message || "").trim();
  const title = (notification.title || "").trim();
  if (aud === "PARENT" || aud === "STUDENT") return true;
  if (options?.isSchool && isLibraryNotification(notification)) return true;
  if (options?.isSchool === false && isWelfareNotification(notification)) return true;
  if (
    cat === "ANNOUNCEMENT" &&
    aud === "ALL" &&
    (/^dear\s+parent\s*\/\s*guardian/i.test(msg) ||
      /^parents\s+of\s+students/i.test(msg) ||
      /academic\s*&\s*attendance\s*advisory\s*[—-]/i.test(title) ||
      /^attendance\s+shortage\s+advisory/i.test(title) ||
      /^mid-term\s+examination\s+report\s+cards\s+published/i.test(title))
  ) {
    return true;
  }
  return false;
}

/**
 * Maps any notification (both newly tagged audienceRole rows and legacy DB rows)
 * to the single Teacher Portal workspace role meant to act on it.
 */
export function resolveTeacherNotificationWorkspaceRole(
  notification?: TeacherNotificationClassifierInput | null
): NotificationWorkspaceTarget {
  const aud = String(notification?.audienceRole || "").toUpperCase().trim();
  const cat = String(notification?.category || "").toUpperCase().trim();
  const title = String(notification?.title || "").toLowerCase();
  const msg = String(notification?.message || "").toLowerCase();

  // Explicit workspace role stored on newly created notifications
  if (aud === "HOD") return "hod";
  if (aud === "CLASS_TEACHER") return "class_teacher";

  // Infer target role cleanly for legacy rows stored with audienceRole = "TEACHER", "STAFF", or "ALL"
  if (
    title.includes("exam marks submitted") ||
    title.includes("section result submitted") ||
    title.includes("lecture log submitted") ||
    title.includes("teaching log") ||
    title.includes("faculty leave request") ||
    title.includes("ia correction requested") ||
    title.includes("hod review queue") ||
    (cat === "ANNOUNCEMENT" && title.includes("department")) ||
    msg.includes("for hod approval") ||
    msg.includes("for hod verification")
  ) {
    return "hod";
  }

  if (
    isWelfareNotification(notification) ||
    title.includes("section result approved") ||
    title.includes("section result returned") ||
    title.includes("section result published") ||
    title.includes("section result finalized") ||
    title.includes("report card published") ||
    title.includes("attendance shortage") ||
    title.includes("defaulter") ||
    (title.includes("student leave") && !title.includes("faculty leave")) ||
    (title.includes("leave") && msg.includes("homeroom")) ||
    (aud === "TEACHER" && cat === "ANNOUNCEMENT" && msg.includes("class teacher"))
  ) {
    return "class_teacher";
  }

  return "teacher";
}

export function doesNotificationMatchTeacherRole(
  activeRole: TeacherRole | NotificationWorkspaceTarget,
  notification?: TeacherNotificationClassifierInput | null,
  options?: TeacherNotificationFilterOptions
): boolean {
  if (!notification) return false;
  if (isTeacherBellExcludedNotification("TEACHER", notification, options)) return false;

  const aud = String(notification.audienceRole || "").toUpperCase().trim();
  // Health & Welfare notifications must stay exclusively in the Class Teacher bell even if tagged STAFF
  if (isWelfareNotification(notification)) {
    return options?.isSchool !== false && activeRole === "class_teacher";
  }

  // Institution-wide circulars meant for All Staff / Faculty show across staff workspaces
  // except parent/student broadcasts and School-removed features excluded above.
  if (aud === "STAFF") {
    return true;
  }

  return resolveTeacherNotificationWorkspaceRole(notification) === activeRole;
}

export function resolveTeacherNotificationAction(
  category?: string | null,
  title?: string | null,
  institutionSlug?: string,
  activeRole?: TeacherRole | NotificationWorkspaceTarget | null,
  options?: TeacherNotificationFilterOptions
): { actionUrl: string | null; actionLabel: string | null } {
  if (!institutionSlug) return { actionUrl: null, actionLabel: null };

  const normCategory = (category || "").toUpperCase();
  const normTitle = (title || "").toLowerCase();
  const base = `/campus/${encodeURIComponent(institutionSlug)}/teacher`;

  if (options?.isSchool && /\blibrary\b|\bbook\s+(due|overdue|issue|issued|reserved|reservation|return)\b/.test(normTitle)) {
    return { actionUrl: null, actionLabel: null };
  }

  if (/\b(welfare|infirmary|health\s+incident|counselling|counseling|safeguarding)\b/.test(normTitle)) {
    if (options?.isSchool !== false && activeRole === "class_teacher") {
      return { actionUrl: `${base}/welfare`, actionLabel: "Open Health & Welfare" };
    }
    return { actionUrl: null, actionLabel: null };
  }

  if (normCategory === "ANNOUNCEMENT") {
    return { actionUrl: `${base}/communication`, actionLabel: "View Announcement" };
  }

  if (normTitle.includes("lecture log") || normTitle.includes("teaching log") || normTitle.includes("logbook")) {
    if (normTitle.includes("approved") || normTitle.includes("returned")) {
      return { actionUrl: `${base}/logbook`, actionLabel: "View Log Book" };
    }
    return { actionUrl: `${base}/hod/logbook`, actionLabel: "Review Lecture Log" };
  }

  if (normTitle.includes("section result")) {
    if (normTitle.includes("submitted")) {
      return { actionUrl: `${base}/hod/result-approvals`, actionLabel: "Review Section Result" };
    }
    return { actionUrl: `${base}/class-teacher/results`, actionLabel: "View Section Results" };
  }

  if (normTitle.includes("exam marks submitted") || normTitle.includes("hod review queue")) {
    return { actionUrl: `${base}/hod/results`, actionLabel: "Open Subject Results Approval" };
  }

  if (
    normTitle.includes("subject marks") ||
    normTitle.includes("exam marks") ||
    normTitle.includes("report card") ||
    normTitle.includes("result")
  ) {
    if (normTitle.includes("report card")) {
      return { actionUrl: `${base}/class-teacher/results`, actionLabel: "View Report Cards" };
    }
    return { actionUrl: `${base}/results`, actionLabel: "Open Results" };
  }

  if (normTitle.includes("faculty leave")) {
    if (normTitle.includes("approved") || normTitle.includes("rejected")) {
      return { actionUrl: `${base}/leave`, actionLabel: "View Leave Status" };
    }
    return { actionUrl: `${base}/hod/leave-approvals`, actionLabel: "Review Faculty Leave" };
  }

  if (normTitle.includes("substitution")) {
    return { actionUrl: `${base}/timetable`, actionLabel: "View Timetable" };
  }

  if (normTitle.includes("leave")) {
    if (normTitle.includes("approved") || normTitle.includes("rejected")) {
      if (activeRole === "class_teacher") {
        return { actionUrl: `${base}/class-teacher/leave-approvals`, actionLabel: "View Leave Queue" };
      }
      return { actionUrl: `${base}/leave`, actionLabel: "View Leave Status" };
    }
    return { actionUrl: `${base}/class-teacher/leave-approvals`, actionLabel: "Review Leave Queue" };
  }

  if (normTitle.includes("internal assessment") || normTitle.includes("ia ")) {
    return { actionUrl: `${base}/assessments`, actionLabel: "Open Internal Assessments" };
  }

  if (normTitle.includes("mentoring")) {
    return { actionUrl: `${base}/mentoring`, actionLabel: "Open Mentoring" };
  }

  if (normTitle.includes("assignment")) {
    return { actionUrl: `${base}/assignments`, actionLabel: "Open Assignments" };
  }

  if (normTitle.includes("quiz")) {
    return { actionUrl: `${base}/quizzes`, actionLabel: "Open Quizzes" };
  }

  if (normTitle.includes("study material") || normTitle.includes("lms")) {
    return { actionUrl: `${base}/lms`, actionLabel: "Open Study Material" };
  }

  if (normTitle.includes("subject allocation") || normTitle.includes("timetable")) {
    return { actionUrl: `${base}/timetable`, actionLabel: "View Timetable" };
  }

  if (activeRole === "hod") {
    return { actionUrl: `${base}/hod`, actionLabel: "Open HoD Workspace" };
  }
  if (activeRole === "class_teacher") {
    return { actionUrl: `${base}/class-teacher`, actionLabel: "Open Class Teacher Workspace" };
  }
  return { actionUrl: base, actionLabel: "Open Workspace" };
}
