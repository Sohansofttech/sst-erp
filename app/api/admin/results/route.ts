import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import {
  getResultBatches,
  publishResultBatch,
  saveExamResults,
  recordAuditLog,
} from "@/lib/services/institution-admin.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, institutionType } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);

    if (!isSchool) {
      const batches = await getResultBatches(institutionId);
      return NextResponse.json({
        success: true,
        data: batches,
      });
    }

    const [batches, marksAudits, resultAudits, genericAudits] = await Promise.all([
      getResultBatches(institutionId),
      db.marksAuditLog.findMany({
        where: { institutionId },
        include: {
          changedByUser: { select: { name: true, email: true } },
          assessmentMark: {
            include: {
              student: { select: { fullName: true, firstName: true, lastName: true } },
              marksSheet: {
                include: {
                  subject: { select: { code: true, name: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      db.resultAuditLog.findMany({
        where: { institutionId },
        include: {
          changedByUser: { select: { name: true, email: true } },
          resultBatch: { select: { batchName: true, batchNumber: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      db.auditLog.findMany({
        where: {
          institutionId,
          entityType: {
            in: ["RESULT_BATCH", "EXAM_RESULT", "SECTION_RESULT", "MARKS_SHEET"],
          },
        },
        include: {
          user: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    const normalizedAudits = [
      ...marksAudits.map((m) => ({
        id: `marks-${m.id}`,
        timestamp: m.createdAt,
        batchName: m.assessmentMark?.marksSheet?.subject?.name || "Assessment Marks",
        action: m.action || "POST_PUBLICATION_CORRECTION",
        studentName:
          m.assessmentMark?.student?.fullName ||
          `${m.assessmentMark?.student?.firstName || ""} ${m.assessmentMark?.student?.lastName || ""}`.trim() ||
          null,
        subjectCode: m.assessmentMark?.marksSheet?.subject?.code || null,
        reason: m.reason,
        previousValue:
          m.previousMarks !== null ? `${Number(m.previousMarks)} marks` : m.previousAttendance || null,
        newValue:
          m.newMarks !== null ? `${Number(m.newMarks)} marks` : m.newAttendance || null,
        performedBy: m.changedByUser?.name || m.changedByUser?.email || "Staff",
      })),
      ...resultAudits.map((r) => ({
        id: `res-${r.id}`,
        timestamp: r.createdAt,
        batchName: r.resultBatch?.batchName || r.resultBatch?.batchNumber || "Result Batch",
        action: r.action || "BATCH_UPDATED",
        studentName: null,
        subjectCode: null,
        reason: r.reason,
        previousValue:
          r.previousStatus || (r.previousSgpa !== null ? `SGPA ${Number(r.previousSgpa)}` : null),
        newValue: r.newStatus || (r.newSgpa !== null ? `SGPA ${Number(r.newSgpa)}` : null),
        performedBy: r.changedByUser?.name || r.changedByUser?.email || "Admin",
      })),
      ...genericAudits.map((g) => {
        let meta: any = {};
        try {
          meta = g.newValuesJson ? JSON.parse(g.newValuesJson) : {};
        } catch {}
        return {
          id: `audit-${g.id}`,
          timestamp: g.createdAt,
          batchName: meta.batchName || meta.title || g.entityType,
          action: g.action,
          studentName: meta.studentName || null,
          subjectCode: meta.subjectCode || null,
          reason: meta.reason || meta.summary || g.action.replace(/_/g, " "),
          previousValue: meta.previousValue || null,
          newValue: meta.newValue || null,
          performedBy: g.user?.name || g.user?.email || "Admin",
        };
      }),
    ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return NextResponse.json({
      success: true,
      data: batches,
      auditLogs: normalizedAudits,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.results && Array.isArray(body.results)) {
      if (!body.examScheduleId || !body.subjectId) {
        return NextResponse.json(
          { success: false, error: "Exam schedule ID and subject ID are required to save results." },
          { status: 400 }
        );
      }
      const saved = await saveExamResults(institutionId, {
        examScheduleId: body.examScheduleId,
        subjectId: body.subjectId,
        results: body.results,
      });
      await recordAuditLog(db, {
        institutionId,
        userId,
        action: "SAVE_EXAM_RESULTS",
        entityType: "EXAM_RESULT",
        entityId: body.examScheduleId,
        newValuesJson: JSON.stringify({
          subjectId: body.subjectId,
          count: saved.count,
          summary: `Recorded marks for ${saved.count} students`,
        }),
      });
      return NextResponse.json({
        success: true,
        message: `Saved results for ${saved.count} students.`,
        data: saved,
      });
    }

    let academicYearId = body.academicYearId;
    if (!academicYearId) {
      const ay = await db.academicYear.findFirst({
        where: { institutionId },
        orderBy: { startDate: "desc" },
      });
      academicYearId = ay?.id;
    }

    const schedule = await db.examSchedule.create({
      data: {
        institutionId,
        academicYearId: academicYearId || "",
        semester: body.semester ? parseInt(body.semester, 10) : 1,
        title: body.name || body.batchName || `Semester ${body.semester || 1} Examination Results`,
        examType: body.examType || "FINAL",
        startDate: body.startDate ? new Date(body.startDate) : new Date(),
        endDate: body.endDate ? new Date(body.endDate) : new Date(),
        isPublished: false,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Result batch schedule created.",
      data: {
        id: schedule.id,
        institutionId: schedule.institutionId,
        name: schedule.title,
        status: "Draft",
        isPublished: false,
        totalStudents: 0,
        passedStudents: 0,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const { id, action } = await req.json();

    if (!id) {
      return NextResponse.json({ success: false, error: "Batch ID required." }, { status: 400 });
    }

    if (action === "PUBLISH" || action === "Published") {
      const updated = await publishResultBatch(institutionId, id);
      await recordAuditLog(db, {
        institutionId,
        userId,
        action: "BATCH_PUBLISHED",
        entityType: "RESULT_BATCH",
        entityId: id,
        newValuesJson: JSON.stringify({ summary: "Result batch published to student/parent portals" }),
      });
      return NextResponse.json({
        success: true,
        message: "Result batch published to students and parents.",
        data: updated,
      });
    }

    if (action === "UNPUBLISH" || action === "Draft") {
      await db.examSchedule.updateMany({
        where: { id, institutionId },
        data: { isPublished: false },
      });
      await recordAuditLog(db, {
        institutionId,
        userId,
        action: "BATCH_UNPUBLISHED",
        entityType: "RESULT_BATCH",
        entityId: id,
        newValuesJson: JSON.stringify({ summary: "Result batch returned to draft" }),
      });
      return NextResponse.json({
        success: true,
        message: "Result batch unpublished and set to draft.",
      });
    }

    return NextResponse.json(
      { success: false, error: `Unsupported result batch action: ${action || "(none)"}. Supported actions: PUBLISH, UNPUBLISH/Draft.` },
      { status: 400 }
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Result batch ID required." }, { status: 400 });
    }
    const existing = await db.examSchedule.findFirst({
      where: { id, institutionId },
      select: { id: true, isPublished: true, title: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Result batch not found or access denied." }, { status: 404 });
    }
    if (existing.isPublished) {
      return NextResponse.json(
        { success: false, error: "Cannot delete a published result batch. Unpublish it first." },
        { status: 409 }
      );
    }
    const res = await db.examSchedule.deleteMany({ where: { id, institutionId } });
    if (res.count === 0) {
      return NextResponse.json({ success: false, error: "Result batch not found or access denied." }, { status: 404 });
    }
    return NextResponse.json({ success: true, message: "Draft result batch deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
