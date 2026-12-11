import "server-only";
import db from "@/lib/db";
import {
  mergeStudentPreferences,
  normalizeStudentPreferences,
  STUDENT_PREFERENCES_SETTING_PREFIX,
  type StudentPreferences,
} from "./settings-shared";

export * from "./settings-shared";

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
