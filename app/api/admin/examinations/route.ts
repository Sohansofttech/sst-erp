import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import {
  ExaminationServiceError,
  getExaminations,
  createExamination,
  createExamSlot,
  updateExamSlot,
  deleteExamSlot,
  deleteExaminationSchedule,
  updateExamination,
  getExamHalls,
  createExamHall,
} from "@/lib/services/examination.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";

function handleExaminationApiError(error: unknown) {
  if (error instanceof ExaminationServiceError) {
    return NextResponse.json(
      {
        success: false,
        error: error.message,
        code: error.code,
        ...(error.conflicts ? { conflicts: error.conflicts } : {}),
      },
      { status: error.statusCode }
    );
  }
  return handleAdminApiError(error);
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const view = req.nextUrl.searchParams.get("view");

    if (view === "halls") {
      const halls = await getExamHalls(institutionId);
      return NextResponse.json({ success: true, data: halls });
    }

    const examinations = await getExaminations(institutionId);
    const halls = await getExamHalls(institutionId);

    return NextResponse.json({
      success: true,
      data: {
        examinations,
        halls,
      },
    });
  } catch (error) {
    return handleExaminationApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body?.type === "HALL") {
      if (!(body.hallCode || body.code) || !body.name || !body.capacity) {
        return NextResponse.json(
          { success: false, error: "Hall code, name, and capacity are required." },
          { status: 400 }
        );
      }
      const hall = await createExamHall(institutionId, {
        code: body.code || body.hallCode,
        name: body.name,
        capacity: Number(body.capacity),
        building: body.building,
        floor: body.floor,
      });
      return NextResponse.json({
        success: true,
        message: "Exam hall configured.",
        data: hall,
      });
    }

    if (body?.type === "SLOT") {
      if (
        !body.examScheduleId ||
        (!body.subjectId && (!body.subjectCode || !body.subjectName)) ||
        !body.examDate ||
        !body.startTime ||
        !body.endTime
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Schedule ID, subject, date, start time, and end time are required.",
          },
          { status: 400 }
        );
      }

      const slot = await createExamSlot(institutionId, {
        examScheduleId: body.examScheduleId,
        subjectId: body.subjectId,
        subjectCode: body.subjectCode || "",
        subjectName: body.subjectName || "",
        examDate: body.examDate,
        startTime: body.startTime,
        endTime: body.endTime,
        mode: body.mode,
        hallId: body.hallId ?? body.examHallId,
        roomNumber: body.roomNumber || "",
        invigilatorId: body.invigilatorId,
        maxMarks: body.maxMarks,
        passingMarks: body.passingMarks,
        instructions: body.instructions,
      });

      return NextResponse.json({
        success: true,
        message: "Examination slot scheduled successfully.",
        data: slot,
      });
    }

    if (!body?.name || !body?.startDate || !body?.endDate) {
      return NextResponse.json(
        { success: false, error: "Exam name and start/end dates are required." },
        { status: 400 }
      );
    }

    const exam = await createExamination(institutionId, {
      name: body.name,
      code: body.code,
      academicYearId: body.academicYearId || "",
      academicTermId: body.academicTermId || body.academicYearId,
      semester: body.semester ? parseInt(body.semester, 10) : 1,
      courseId: body.courseId,
      classId: body.classId,
      sectionId: body.sectionId,
      divisionId: body.divisionId,
      description: body.description,
      type: body.examType || body.type || "FINAL",
      startDate: new Date(body.startDate),
      endDate: new Date(body.endDate),
    });

    return NextResponse.json({
      success: true,
      message: "Examination schedule created successfully.",
      data: exam,
    });
  } catch (error) {
    return handleExaminationApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body?.type === "SLOT") {
      const slotId = typeof body.id === "string" ? body.id : body.slotId;
      if (!slotId) {
        return NextResponse.json({ success: false, error: "Slot ID is required." }, { status: 400 });
      }
      const updatedSlot = await updateExamSlot(institutionId, slotId, {
        examScheduleId: body.examScheduleId,
        subjectId: body.subjectId,
        subjectCode: body.subjectCode,
        subjectName: body.subjectName,
        examDate: body.examDate,
        startTime: body.startTime,
        endTime: body.endTime,
        mode: body.mode,
        hallId: body.hallId ?? body.examHallId,
        roomNumber: body.roomNumber,
        invigilatorId: body.invigilatorId,
        maxMarks: body.maxMarks,
        passingMarks: body.passingMarks,
        instructions: body.instructions,
      });

      return NextResponse.json({
        success: true,
        message: "Examination slot updated successfully.",
        data: updatedSlot,
      });
    }

    const { id } = body || {};
    if (!id) {
      return NextResponse.json({ success: false, error: "Examination ID required." }, { status: 400 });
    }

    const updated = await updateExamination(institutionId, id, {
      name: body.name,
      code: body.code,
      type: body.type,
      academicYearId: body.academicYearId,
      courseId: body.courseId,
      classId: body.classId,
      sectionId: body.sectionId,
      divisionId: body.divisionId,
      description: body.description,
      startDate: body.startDate,
      endDate: body.endDate,
      status: body.status,
    });

    return NextResponse.json({
      success: true,
      message: "Examination updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleExaminationApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");
    const type = req.nextUrl.searchParams.get("type");

    if (!id) {
      return NextResponse.json({ success: false, error: "ID required." }, { status: 400 });
    }

    if (type === "HALL") {
      const hallRes = await db.examHall.deleteMany({ where: { id, institutionId } });
      if (hallRes.count === 0) {
        return NextResponse.json(
          { success: false, error: "Exam hall not found or access denied." },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, message: "Exam hall deleted." });
    }

    if (type === "SLOT") {
      await deleteExamSlot(institutionId, id);
      return NextResponse.json({ success: true, message: "Examination slot deleted." });
    }

    await deleteExaminationSchedule(institutionId, id);
    return NextResponse.json({ success: true, message: "Examination deleted." });
  } catch (error) {
    return handleExaminationApiError(error);
  }
}
