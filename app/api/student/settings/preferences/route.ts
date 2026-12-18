import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/session";
import { assertStudentPasswordChanged } from "@/lib/security/authorize";
import { apiErrorResponse } from "@/lib/api/response";
import {
  getStudentPreferences,
  saveStudentPreferences,
} from "@/lib/student/settings";

const DISALLOWED_PROFILE_KEYS = [
  "userId",
  "studentId",
  "institutionId",
  "email",
  "phone",
  "fullName",
  "name",
  "dateOfBirth",
  "gender",
  "admissionNumber",
  "rollNumber",
  "role",
];

export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, ["STUDENT"]);
    assertStudentPasswordChanged(session);

    const preferences = await getStudentPreferences(session.userId);
    return NextResponse.json(
      {
        success: true,
        data: preferences,
        mandatoryCategories: [
          "System & Security Alerts",
          "Password & Account Notifications",
          "Profile Correction Decisions",
        ],
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      },
    );
  } catch (err: any) {
    return apiErrorResponse(err, "Failed to load preferences.");
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await requireRole(req, ["STUDENT"]);
    assertStudentPasswordChanged(session);

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: "Invalid preferences payload." },
        { status: 400 },
      );
    }

    for (const forbiddenKey of DISALLOWED_PROFILE_KEYS) {
      if (body[forbiddenKey] !== undefined) {
        return NextResponse.json(
          {
            success: false,
            error: `Cannot modify "${forbiddenKey}" via settings preferences.`,
          },
          { status: 400 },
        );
      }
    }

    const updated = await saveStudentPreferences(session.userId, body);
    return NextResponse.json({
      success: true,
      message: "Preferences saved successfully.",
      data: updated,
    });
  } catch (err: any) {
    return apiErrorResponse(err, "Failed to save preferences.");
  }
}
