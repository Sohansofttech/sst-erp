import db from "@/lib/db";

export const STUDENT_PREFERENCES_SETTING_PREFIX = "student.preferences:";

export type StudentThemeMode = "system" | "light" | "dark";
export type StudentDateFormat = "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
export type StudentTimeFormat = "12h" | "24h";
export type StudentFontSize = "small" | "medium" | "large";

export interface StudentNotificationCategories {
  attendanceUpdates: boolean;
  assignmentReminders: boolean;
  examSchedules: boolean;
  examResults: boolean;
  feeReminders: boolean;
  timetableChanges: boolean;
  announcements: boolean;
}

export interface StudentPreferences {
  notifications: {
    channels: {
      inApp: boolean;
      email: boolean;
    };
    categories: StudentNotificationCategories;
  };
  appearance: {
    language: "en";
    theme: StudentThemeMode;
    dateFormat: StudentDateFormat;
    timeFormat: StudentTimeFormat;
  };
  accessibility: {
    fontSize: StudentFontSize;
    highContrast: boolean;
    reducedMotion: boolean;
  };
}

export const DEFAULT_STUDENT_PREFERENCES: StudentPreferences = {
  notifications: {
    channels: {
      inApp: true,
      email: true,
    },
    categories: {
      attendanceUpdates: true,
      assignmentReminders: true,
      examSchedules: true,
      examResults: true,
      feeReminders: true,
      timetableChanges: true,
      announcements: true,
    },
  },
  appearance: {
    language: "en",
    theme: "system",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "12h",
  },
  accessibility: {
    fontSize: "medium",
    highContrast: false,
    reducedMotion: false,
  },
};

const VALID_THEMES = new Set<StudentThemeMode>(["system", "light", "dark"]);
const VALID_DATE_FORMATS = new Set<StudentDateFormat>(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]);
const VALID_TIME_FORMATS = new Set<StudentTimeFormat>(["12h", "24h"]);
const VALID_FONT_SIZES = new Set<StudentFontSize>(["small", "medium", "large"]);

export function normalizeStudentPreferences(raw: unknown): StudentPreferences {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};

  const rawNotif =
    obj.notifications && typeof obj.notifications === "object"
      ? (obj.notifications as Record<string, unknown>)
      : {};
  const rawChannels =
    rawNotif.channels && typeof rawNotif.channels === "object"
      ? (rawNotif.channels as Record<string, unknown>)
      : {};
  const rawCategories =
    rawNotif.categories && typeof rawNotif.categories === "object"
      ? (rawNotif.categories as Record<string, unknown>)
      : {};

  const rawAppearance =
    obj.appearance && typeof obj.appearance === "object"
      ? (obj.appearance as Record<string, unknown>)
      : {};
  const rawAccessibility =
    obj.accessibility && typeof obj.accessibility === "object"
      ? (obj.accessibility as Record<string, unknown>)
      : {};

  return {
    notifications: {
      channels: {
        inApp:
          typeof rawChannels.inApp === "boolean"
            ? rawChannels.inApp
            : DEFAULT_STUDENT_PREFERENCES.notifications.channels.inApp,
        email:
          typeof rawChannels.email === "boolean"
            ? rawChannels.email
            : DEFAULT_STUDENT_PREFERENCES.notifications.channels.email,
      },
      categories: {
        attendanceUpdates:
          typeof rawCategories.attendanceUpdates === "boolean"
            ? rawCategories.attendanceUpdates
            : DEFAULT_STUDENT_PREFERENCES.notifications.categories.attendanceUpdates,
        assignmentReminders:
          typeof rawCategories.assignmentReminders === "boolean"
            ? rawCategories.assignmentReminders
            : DEFAULT_STUDENT_PREFERENCES.notifications.categories.assignmentReminders,
        examSchedules:
          typeof rawCategories.examSchedules === "boolean"
            ? rawCategories.examSchedules
            : DEFAULT_STUDENT_PREFERENCES.notifications.categories.examSchedules,
        examResults:
          typeof rawCategories.examResults === "boolean"
            ? rawCategories.examResults
            : DEFAULT_STUDENT_PREFERENCES.notifications.categories.examResults,
        feeReminders:
          typeof rawCategories.feeReminders === "boolean"
            ? rawCategories.feeReminders
            : DEFAULT_STUDENT_PREFERENCES.notifications.categories.feeReminders,
        timetableChanges:
          typeof rawCategories.timetableChanges === "boolean"
            ? rawCategories.timetableChanges
            : DEFAULT_STUDENT_PREFERENCES.notifications.categories.timetableChanges,
        announcements:
          typeof rawCategories.announcements === "boolean"
            ? rawCategories.announcements
            : DEFAULT_STUDENT_PREFERENCES.notifications.categories.announcements,
      },
    },
    appearance: {
      language: "en",
      theme: VALID_THEMES.has(rawAppearance.theme as StudentThemeMode)
        ? (rawAppearance.theme as StudentThemeMode)
        : DEFAULT_STUDENT_PREFERENCES.appearance.theme,
      dateFormat: VALID_DATE_FORMATS.has(rawAppearance.dateFormat as StudentDateFormat)
        ? (rawAppearance.dateFormat as StudentDateFormat)
        : DEFAULT_STUDENT_PREFERENCES.appearance.dateFormat,
      timeFormat: VALID_TIME_FORMATS.has(rawAppearance.timeFormat as StudentTimeFormat)
        ? (rawAppearance.timeFormat as StudentTimeFormat)
        : DEFAULT_STUDENT_PREFERENCES.appearance.timeFormat,
    },
    accessibility: {
      fontSize: VALID_FONT_SIZES.has(rawAccessibility.fontSize as StudentFontSize)
        ? (rawAccessibility.fontSize as StudentFontSize)
        : DEFAULT_STUDENT_PREFERENCES.accessibility.fontSize,
      highContrast:
        typeof rawAccessibility.highContrast === "boolean"
          ? rawAccessibility.highContrast
          : DEFAULT_STUDENT_PREFERENCES.accessibility.highContrast,
      reducedMotion:
        typeof rawAccessibility.reducedMotion === "boolean"
          ? rawAccessibility.reducedMotion
          : DEFAULT_STUDENT_PREFERENCES.accessibility.reducedMotion,
    },
  };
}

export function mergeStudentPreferences(
  current: StudentPreferences,
  patch: unknown,
): StudentPreferences {
  const p =
    patch && typeof patch === "object" && !Array.isArray(patch)
      ? (patch as Record<string, unknown>)
      : {};
  const pNotif =
    p.notifications && typeof p.notifications === "object"
      ? (p.notifications as Record<string, unknown>)
      : {};
  const pChannels =
    pNotif.channels && typeof pNotif.channels === "object"
      ? (pNotif.channels as Record<string, unknown>)
      : {};
  const pCategories =
    pNotif.categories && typeof pNotif.categories === "object"
      ? (pNotif.categories as Record<string, unknown>)
      : {};
  const pAppearance =
    p.appearance && typeof p.appearance === "object"
      ? (p.appearance as Record<string, unknown>)
      : {};
  const pAccessibility =
    p.accessibility && typeof p.accessibility === "object"
      ? (p.accessibility as Record<string, unknown>)
      : {};

  return normalizeStudentPreferences({
    notifications: {
      channels: {
        ...current.notifications.channels,
        ...pChannels,
      },
      categories: {
        ...current.notifications.categories,
        ...pCategories,
      },
    },
    appearance: {
      ...current.appearance,
      ...pAppearance,
    },
    accessibility: {
      ...current.accessibility,
      ...pAccessibility,
    },
  });
}

export function resolveNotificationCategoryKey(
  category?: string | null,
  title?: string | null,
): keyof StudentNotificationCategories | "MANDATORY" {
  const normCategory = String(category || "").toUpperCase();
  const normTitle = String(title || "").toLowerCase();

  if (normCategory === "SYSTEM") {
    return "MANDATORY";
  }
  if (normCategory === "FEE") {
    return "feeReminders";
  }
  if (normCategory === "EXAMINATION") {
    return normTitle.includes("result") || normTitle.includes("report card")
      ? "examResults"
      : "examSchedules";
  }
  if (normCategory === "ACADEMIC") {
    if (normTitle.includes("attendance") || normTitle.includes("leave")) {
      return "attendanceUpdates";
    }
    if (normTitle.includes("timetable") || normTitle.includes("schedule")) {
      return "timetableChanges";
    }
    return "assignmentReminders";
  }
  return "announcements";
}

/**
 * Evaluates whether an in-app or email notification should be delivered to a
 * user based on their persisted preferences. Mandatory institutional/security
 * alerts (SYSTEM or explicit mandatory flag) can never be muted.
 */
export function resolveNotificationDeliveryForUser(
  rawPrefs: unknown,
  params: {
    category?: string | null;
    title?: string | null;
    isMandatory?: boolean;
  },
): { allowInApp: boolean; allowEmail: boolean; mandatory: boolean } {
  const categoryKey = resolveNotificationCategoryKey(params.category, params.title);
  if (params.isMandatory || categoryKey === "MANDATORY") {
    return { allowInApp: true, allowEmail: true, mandatory: true };
  }

  const prefs = normalizeStudentPreferences(rawPrefs);
  const categoryEnabled = prefs.notifications.categories[categoryKey];
  if (!categoryEnabled) {
    return { allowInApp: false, allowEmail: false, mandatory: false };
  }

  return {
    allowInApp: prefs.notifications.channels.inApp,
    allowEmail: prefs.notifications.channels.email,
    mandatory: false,
  };
}

export async function getStudentPreferences(userId: string): Promise<StudentPreferences> {
  const setting = await db.platformSetting.findUnique({
    where: { key: `${STUDENT_PREFERENCES_SETTING_PREFIX}${userId}` },
    select: { value: true },
  });
  return normalizeStudentPreferences(setting?.value);
}

export async function saveStudentPreferences(
  userId: string,
  patch: unknown,
): Promise<StudentPreferences> {
  const existing = await getStudentPreferences(userId);
  const next = mergeStudentPreferences(existing, patch);

  await db.platformSetting.upsert({
    where: { key: `${STUDENT_PREFERENCES_SETTING_PREFIX}${userId}` },
    update: {
      value: next as unknown as object,
    },
    create: {
      key: `${STUDENT_PREFERENCES_SETTING_PREFIX}${userId}`,
      value: next as unknown as object,
    },
  });

  return next;
}
