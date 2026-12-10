import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import { submitHostelLeaveRequest } from "@/lib/services/institution-admin.service";

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);

    if (!session.studentId && !session.activeChildId) {
      return NextResponse.json(
        { success: false, error: "Student ID not found in session." },
        { status: 400 }
      );
    }

    const studentId = session.studentId || session.activeChildId!;
    const institutionId = session.institutionId;

    // Verify student belongs to institution
    await authorizeStudentOrParentAccess(session, studentId);

    const body = await req.json();
    const { leaveType, departureDate, returnDate, destination, purpose, emergencyContact } = body;

    if (!leaveType || !departureDate || !returnDate || !purpose) {
      return NextResponse.json(
        { success: false, error: "Leave type, departure date, return date, and purpose are required." },
        { status: 400 }
      );
    }

    if (!["OUT_PASS", "NIGHT_STAY", "VACATION", "MEDICAL"].includes(leaveType)) {
      return NextResponse.json(
        { success: false, error: "Invalid leave type. Must be OUT_PASS, NIGHT_STAY, VACATION, or MEDICAL." },
        { status: 400 }
      );
    }

    const depDate = new Date(departureDate);
    const retDate = new Date(returnDate);

    if (retDate <= depDate) {
      return NextResponse.json(
        { success: false, error: "Return date must be after departure date." },
        { status: 400 }
      );
    }

    const leaveRequest = await submitHostelLeaveRequest(institutionId, {
      studentId,
      leaveType: leaveType as "OUT_PASS" | "NIGHT_STAY" | "VACATION" | "MEDICAL",
      departureDate: depDate,
      returnDate: retDate,
      destination: destination?.trim() || undefined,
      purpose: purpose.trim(),
      emergencyContact: emergencyContact?.trim() || undefined,
    });

    return NextResponse.json({
      success: true,
      message: "Leave request submitted successfully.",
      data: leaveRequest,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to submit leave request" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}