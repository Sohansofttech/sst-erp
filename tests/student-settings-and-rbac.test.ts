import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_STUDENT_PREFERENCES,
  mergeStudentPreferences,
  normalizeStudentPreferences,
  resolveNotificationDeliveryForUser,
} from "../lib/student/settings-shared";
import { getStudentSettingsHref } from "../components/layout/Header";

test("normalizes and merges notification, appearance, and accessibility preferences safely", () => {
  const normalized = normalizeStudentPreferences({
    notifications: {
      channels: { inApp: true, email: false },
      categories: { attendanceUpdates: false, feeReminders: true },
    },
    appearance: {
      language: "fr", // unsupported language must fall back to "en"
      theme: "dark",
      dateFormat: "YYYY-MM-DD",
      timeFormat: "24h",
    },
    accessibility: {
      fontSize: "large",
      highContrast: true,
      reducedMotion: true,
    },
  });

  assert.equal(normalized.appearance.language, "en");
  assert.equal(normalized.appearance.theme, "dark");
  assert.equal(normalized.appearance.dateFormat, "YYYY-MM-DD");
  assert.equal(normalized.appearance.timeFormat, "24h");
  assert.equal(normalized.accessibility.fontSize, "large");
  assert.equal(normalized.accessibility.highContrast, true);
  assert.equal(normalized.accessibility.reducedMotion, true);
  assert.equal(normalized.notifications.channels.email, false);
  assert.equal(normalized.notifications.categories.attendanceUpdates, false);
  assert.equal(normalized.notifications.categories.feeReminders, true);

  const merged = mergeStudentPreferences(DEFAULT_STUDENT_PREFERENCES, {
    appearance: { theme: "light" },
  });
  assert.equal(merged.appearance.theme, "light");
  assert.equal(merged.accessibility.fontSize, "medium");
});

test("notification delivery respects user preferences while enforcing mandatory alerts", () => {
  const mutedPrefs = {
    notifications: {
      channels: { inApp: false, email: false },
      categories: {
        attendanceUpdates: false,
        assignmentReminders: false,
        examSchedules: false,
        examResults: false,
        feeReminders: false,
        timetableChanges: false,
        announcements: false,
      },
    },
  };

  assert.deepEqual(
    resolveNotificationDeliveryForUser(mutedPrefs, {
      category: "ANNOUNCEMENT",
      title: "Campus Notice",
    }),
    { allowInApp: false, allowEmail: false, mandatory: false },
  );

  // SYSTEM and explicit mandatory alerts can never be muted
  assert.deepEqual(
    resolveNotificationDeliveryForUser(mutedPrefs, {
      category: "SYSTEM",
      title: "Password Changed",
    }),
    { allowInApp: true, allowEmail: true, mandatory: true },
  );

  assert.deepEqual(
    resolveNotificationDeliveryForUser(mutedPrefs, {
      category: "FEE",
      title: "Mandatory Fee Notice",
      isMandatory: true,
    }),
    { allowInApp: true, allowEmail: true, mandatory: true },
  );
});

test("enforces RBAC across Student, Teacher, Institution Admin, and Super Admin APIs", () => {
  const profileRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/profile/route.ts"),
    "utf8",
  );
  assert.match(profileRoute, /export async function GET/);
  assert.doesNotMatch(profileRoute, /export async function (POST|PUT|PATCH|DELETE)/);
  assert.match(profileRoute, /authorizeStudentOrParentAccess\(session,\s*requestedStudentId\)/);

  const photoRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/profile/photo/route.ts"),
    "utf8",
  );
  assert.match(photoRoute, /=== "TEACHER"/);
  assert.match(photoRoute, /Teachers cannot modify student profile photos/);

  const prefsRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/settings/preferences/route.ts"),
    "utf8",
  );
  assert.match(prefsRoute, /requireRole\(req,\s*\["STUDENT"\]\)/);
  assert.match(prefsRoute, /assertStudentPasswordChanged\(session\)/);
  assert.match(prefsRoute, /DISALLOWED_PROFILE_KEYS/);

  const secRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/settings/security/route.ts"),
    "utf8",
  );
  assert.match(secRoute, /requireRole\(req,\s*\["STUDENT"\]\)/);
  assert.match(secRoute, /REVOKE_OTHER_SESSIONS/);
  assert.doesNotMatch(secRoute, /passwordHash/);

  const queriesRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/queries/route.ts"),
    "utf8",
  );
  assert.match(queriesRoute, /institutionId:\s*session\.institutionId/);
  assert.match(queriesRoute, /userId:\s*session\.userId/);

  const authorizeSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/security/authorize.ts"),
    "utf8",
  );
  assert.match(authorizeSrc, /IDOR protection: Students are not permitted/);
  assert.match(authorizeSrc, /requireRead\(\{/);

  const adminStudentsRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/admin/students/route.ts"),
    "utf8",
  );
  assert.match(adminStudentsRoute, /PERMISSIONS\.STUDENTS_READ/);
});

test("student profile menu links to Settings only for Students", () => {
  const headerSrc = fs.readFileSync(
    path.join(process.cwd(), "components/layout/Header.tsx"),
    "utf8",
  );
  assert.match(headerSrc, /\/student\/profile/);
  assert.match(headerSrc, /\/student\/settings/);

  assert.equal(getStudentSettingsHref("STUDENT"), "/student/settings");
  assert.equal(getStudentSettingsHref("PARENT"), null);
  assert.equal(getStudentSettingsHref("INSTITUTION_ADMIN"), null);
});

test("client settings components never import server-only database modules", () => {
  const settingsPageSrc = fs.readFileSync(
    path.join(process.cwd(), "app/student/settings/page.tsx"),
    "utf8",
  );
  assert.match(settingsPageSrc, /from "@\/lib\/student\/settings-shared"/);
  assert.doesNotMatch(settingsPageSrc, /from "@\/lib\/student\/settings"/);
  assert.doesNotMatch(settingsPageSrc, /@\/lib\/db/);
  assert.doesNotMatch(settingsPageSrc, /from "pg"/);

  const applierSrc = fs.readFileSync(
    path.join(process.cwd(), "components/student/StudentPreferencesApplier.tsx"),
    "utf8",
  );
  assert.match(applierSrc, /from "@\/lib\/student\/settings-shared"/);
  assert.doesNotMatch(applierSrc, /from "@\/lib\/student\/settings"/);
  assert.doesNotMatch(applierSrc, /@\/lib\/db/);

  const serverSettingsSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/student/settings.ts"),
    "utf8",
  );
  assert.match(serverSettingsSrc, /import "server-only"/);
  assert.match(serverSettingsSrc, /from "@\/lib\/db"/);
});
