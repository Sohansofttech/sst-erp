import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { recordAuditLog } from "@/lib/services/institution-admin.service";

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.EXAMS_READ,
    });
    await requireSchoolInstitution(institutionId, "School Grading Scales");
    await requireReadReq(req, institutionId);

    const courseId = req.nextUrl.searchParams.get("courseId") || null;

    const [scales, policy] = await Promise.all([
      db.gradingScale.findMany({
        where: { institutionId, courseId, isActive: true },
        orderBy: [{ displayOrder: "asc" }, { minPercentage: "desc" }],
      }),
      db.schoolPolicy.findFirst({
        where: { institutionId, divisionId: null },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        name: scales[0]?.name || "School Grading Scale",
        courseId,
        grades: scales.map((s) => ({
          id: s.id,
          grade: s.grade,
          minPercentage: Number(s.minPercentage),
          maxPercentage: Number(s.maxPercentage),
          gradePoint: Number(s.gradePoint),
          description: s.description || "",
          isPassing: s.isPassing,
          displayOrder: s.displayOrder,
        })),
        policy: policy
          ? {
              gradingPattern: policy.gradingPattern,
              showRankOnReportCard: policy.showRankOnReportCard,
              minPassPercentage: Number(policy.minPassPercentage),
              iaWeightage: policy.iaWeightage,
              examWeightage: policy.examWeightage,
            }
          : null,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireSchoolInstitution(institutionId, "School Grading Scales");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const scaleName = String(body?.name || "School Grading Scale").trim();
    const gradesInput = Array.isArray(body?.grades) ? body.grades : null;
    if (!gradesInput || gradesInput.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one grade band is required." },
        { status: 400 }
      );
    }

    const courseId =
      typeof body?.courseId === "string" && body.courseId.trim() ? body.courseId.trim() : null;
    if (courseId) {
      const ownedCourse = await db.course.findFirst({
        where: { id: courseId, institutionId },
        select: { id: true },
      });
      if (!ownedCourse) {
        return NextResponse.json(
          { success: false, error: "Course not found in this institution." },
          { status: 404 }
        );
      }
    }

    const seenGrades = new Set<string>();
    const normalizedGrades = gradesInput.map((g: any, idx: number) => {
      const grade = String(g?.grade || "").trim();
      const minPercentage = Number(g?.minPercentage);
      const maxPercentage = Number(g?.maxPercentage);
      const gradePoint = Number(g?.gradePoint ?? 0);
      if (!grade) {
        throw new Error(`Row ${idx + 1}: grade label is required.`);
      }
      const gradeKey = grade.toUpperCase();
      if (seenGrades.has(gradeKey)) {
        throw new Error(`Duplicate grade label "${grade}" is not allowed.`);
      }
      seenGrades.add(gradeKey);

      if (
        !Number.isFinite(minPercentage) ||
        !Number.isFinite(maxPercentage) ||
        minPercentage < 0 ||
        maxPercentage > 100 ||
        minPercentage > maxPercentage
      ) {
        throw new Error(
          `Grade "${grade}": minPercentage and maxPercentage must be between 0 and 100 with min <= max.`
        );
      }
      if (!Number.isFinite(gradePoint) || gradePoint < 0 || gradePoint > 100) {
        throw new Error(`Grade "${grade}": gradePoint must be a valid non-negative number.`);
      }
      return {
        grade,
        minPercentage,
        maxPercentage,
        gradePoint,
        description: g?.description ? String(g.description).trim() : null,
        isPassing: Boolean(g?.isPassing ?? true),
        displayOrder: idx + 1,
      };
    });

    const iaWeightage =
      body?.iaWeightage !== undefined ? Number(body.iaWeightage) : undefined;
    const examWeightage =
      body?.examWeightage !== undefined ? Number(body.examWeightage) : undefined;
    const minPassPercentage =
      body?.minPassPercentage !== undefined ? Number(body.minPassPercentage) : undefined;

    if (
      iaWeightage !== undefined &&
      examWeightage !== undefined &&
      (!Number.isFinite(iaWeightage) ||
        !Number.isFinite(examWeightage) ||
        iaWeightage < 0 ||
        examWeightage < 0 ||
        iaWeightage + examWeightage !== 100)
    ) {
      return NextResponse.json(
        { success: false, error: "iaWeightage + examWeightage must equal 100." },
        { status: 400 }
      );
    }

    const saved = await db.$transaction(async (tx) => {
      await tx.gradingScale.deleteMany({
        where: { institutionId, courseId },
      });

      const created = await Promise.all(
        normalizedGrades.map((g: (typeof normalizedGrades)[number]) =>
          tx.gradingScale.create({
            data: {
              institutionId,
              courseId,
              name: scaleName,
              grade: g.grade,
              minPercentage: g.minPercentage,
              maxPercentage: g.maxPercentage,
              gradePoint: g.gradePoint,
              description: g.description,
              isPassing: g.isPassing,
              displayOrder: g.displayOrder,
              isActive: true,
            },
          })
        )
      );

      if (
        iaWeightage !== undefined ||
        examWeightage !== undefined ||
        minPassPercentage !== undefined ||
        body?.gradingPattern !== undefined ||
        body?.showRankOnReportCard !== undefined
      ) {
        const existingPolicy = await tx.schoolPolicy.findFirst({
          where: { institutionId, divisionId: null },
        });
        const policyPatch: Record<string, any> = {
          ...(iaWeightage !== undefined ? { iaWeightage } : {}),
          ...(examWeightage !== undefined ? { examWeightage } : {}),
          ...(minPassPercentage !== undefined && Number.isFinite(minPassPercentage)
            ? { minPassPercentage }
            : {}),
          ...(body?.gradingPattern ? { gradingPattern: String(body.gradingPattern) } : {}),
          ...(body?.showRankOnReportCard !== undefined
            ? { showRankOnReportCard: Boolean(body.showRankOnReportCard) }
            : {}),
        };
        if (existingPolicy) {
          await tx.schoolPolicy.update({
            where: { id: existingPolicy.id },
            data: policyPatch,
          });
        } else {
          await tx.schoolPolicy.create({
            data: {
              institutionId,
              divisionId: null,
              ...policyPatch,
            },
          });
        }
      }

      await recordAuditLog(tx, {
        institutionId,
        actorUserId: userId || null,
        action: "GRADING_SCALE_UPDATED",
        entityType: "GRADING_SCALE",
        entityId: courseId || institutionId,
        newValuesJson: JSON.stringify({
          name: scaleName,
          courseId,
          gradeCount: created.length,
        }),
      });

      return created;
    });

    return NextResponse.json({
      success: true,
      message: "Grading scale saved to database.",
      data: {
        name: scaleName,
        courseId,
        grades: saved.map((s) => ({
          id: s.id,
          grade: s.grade,
          minPercentage: Number(s.minPercentage),
          maxPercentage: Number(s.maxPercentage),
          gradePoint: Number(s.gradePoint),
          description: s.description || "",
          isPassing: s.isPassing,
          displayOrder: s.displayOrder,
        })),
      },
    });
  } catch (error: any) {
    if (
      typeof error?.message === "string" &&
      (error.message.startsWith("Row ") ||
        error.message.startsWith("Duplicate grade") ||
        error.message.startsWith("Grade "))
    ) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  return PUT(req);
}
