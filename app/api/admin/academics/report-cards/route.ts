import { NextRequest, NextResponse } from "next/server";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import db from "@/lib/db";
import {
  calculateGradeLetter,
  resolveGradeFromScales,
  type DbGradingScaleBand,
} from "@/lib/academics/school-grading";
import { calculateAttendance, type RawAttendanceRecord } from "@/lib/services/attendance-calculator";
import { loadInstitutionCalendarExclusions } from "@/lib/services/attendance-calendar-context";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";

export async function GET(req: NextRequest) {
  try {
    const context = await resolveDivisionContext(req);
    await requireReadReq(req, context.institutionId);
    const institutionId = context.institutionId;
    const isSchool = await isSchoolInstitutionId(institutionId);

    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get("studentId");
    const classId = searchParams.get("classId");
    const academicTermId = searchParams.get("academicTermId");
    const termName = searchParams.get("termName") || "Term 1";

    const studentWhere: any = {
      institutionId,
      status: "ACTIVE",
    };

    if (studentId) {
      studentWhere.id = studentId;
    } else if (classId) {
      studentWhere.enrollments = {
        some: { classId, status: "ACTIVE" },
      };
    } else if (context.activeDivisionId) {
      studentWhere.currentDivisionId = context.activeDivisionId;
    }

    const students: any[] = await (db.student as any).findMany({
      where: studentWhere,
      include: {
        currentDivision: {
          select: { id: true, name: true, code: true, type: true, academicSettings: true },
        },
        enrollments: {
          where: { status: "ACTIVE" },
          include: {
            class: {
              select: { id: true, name: true, code: true, gradeLevel: true, stream: true },
            },
          },
          take: 1,
        },
      },
      take: 50,
      orderBy: { rollNumber: "asc" },
    });

    if (students.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        message: "No students found matching criteria.",
      });
    }

    const studentIds = students.map((s) => s.id);

    const [termObj, gradingScalesRaw, schoolPolicy, exclusions, allRecords, allAttendanceRecs] =
      await Promise.all([
        academicTermId
          ? db.academicTerm.findFirst({
              where: { id: academicTermId, institutionId },
            })
          : Promise.resolve(null),
        isSchool
          ? db.gradingScale.findMany({
              where: { institutionId, isActive: true },
              orderBy: [{ displayOrder: "asc" }, { minPercentage: "desc" }],
            })
          : Promise.resolve([]),
        isSchool
          ? db.schoolPolicy.findFirst({
              where: {
                institutionId,
                ...(context.activeDivisionId ? { divisionId: context.activeDivisionId } : {}),
              },
              orderBy: { createdAt: "asc" },
            })
          : Promise.resolve(null),
        isSchool ? loadInstitutionCalendarExclusions(institutionId) : Promise.resolve(null),
        db.assessmentRecord.findMany({
          where: {
            institutionId,
            studentId: { in: studentIds },
          },
          include: {
            subject: { select: { id: true, name: true, code: true } },
          },
          orderBy: { conductedDate: "desc" },
          take: 1500,
        }),
        db.attendanceRecord.findMany({
          where: { institutionId, studentId: { in: studentIds } },
          select: { studentId: true, subjectId: true, date: true, status: true, recordedAt: true, periodNumber: true },
          take: 5000,
        }),
      ]);

    const effectiveTermName = termObj?.name || termName;
    const gradingScales: DbGradingScaleBand[] = gradingScalesRaw.map((g) => ({
      grade: g.grade,
      minPercentage: Number(g.minPercentage),
      maxPercentage: Number(g.maxPercentage),
      gradePoint: Number(g.gradePoint),
      isPassing: g.isPassing,
      description: g.description,
    }));
    const minPassPercentage = Number(schoolPolicy?.minPassPercentage ?? 33);
    const showRankOnReportCard = Boolean(schoolPolicy?.showRankOnReportCard ?? false);

    // Filter term-matched assessment records
    const termRecords = allRecords.filter((rec) =>
      rec.assessmentName.toLowerCase().includes(effectiveTermName.toLowerCase())
    );
    const effectiveAllRecords = termRecords.length > 0 ? termRecords : allRecords;

    const recordsByStudent = new Map<string, typeof effectiveAllRecords>();
    for (const rec of effectiveAllRecords) {
      const list = recordsByStudent.get(rec.studentId);
      if (list) list.push(rec);
      else recordsByStudent.set(rec.studentId, [rec]);
    }

    const attByStudent = new Map<string, RawAttendanceRecord[]>();
    for (const att of allAttendanceRecs) {
      const list = attByStudent.get(att.studentId) || [];
      list.push({
        studentId: att.studentId,
        subjectId: att.subjectId || undefined,
        date: att.date,
        status: att.status,
        recordedAt: att.recordedAt,
        periodNumber: (att as any).periodNumber ?? 1,
      });
      attByStudent.set(att.studentId, list);
    }

    const missingRecordStudentIds = studentIds.filter((id) => !recordsByStudent.has(id));
    const examResultsByStudent = new Map<string, any[]>();
    if (missingRecordStudentIds.length > 0) {
      const allExamResults = await db.examResult.findMany({
        where: { institutionId, studentId: { in: missingRecordStudentIds } },
        include: { subject: { select: { id: true, name: true, code: true } } },
        orderBy: { publishedAt: "desc" },
        take: 1000,
      });
      for (const er of allExamResults) {
        const list = examResultsByStudent.get(er.studentId);
        if (list) list.push(er);
        else examResultsByStudent.set(er.studentId, [er]);
      }
    }

    const rawCards = students.map((student) => {
      const records = recordsByStudent.get(student.id) ?? [];
      const examResults = records.length === 0 ? examResultsByStudent.get(student.id) ?? [] : [];

      let subjectItems: any[] = [];
      if (records.length > 0) {
        subjectItems = records.map((r) => {
          const pct = r.maxMarks > 0 ? (r.marksObtained / r.maxMarks) * 100 : 0;
          const match = isSchool
            ? resolveGradeFromScales(pct, gradingScales, minPassPercentage)
            : {
                grade: calculateGradeLetter(pct),
                gradePoint: 0,
                isPassing: pct >= 33,
                description: null,
              };
          return {
            subjectId: r.subjectId,
            subjectName: r.subject?.name || "Subject",
            subjectCode: r.subject?.code || "SUB",
            maxMarks: r.maxMarks,
            marksObtained: r.marksObtained,
            percentage: Math.round(pct * 10) / 10,
            grade: match.grade,
            ...(isSchool ? { gradePoint: match.gradePoint } : {}),
            isPassed: match.isPassing,
            remarks: r.remarks || match.description || (match.isPassing ? "Pass" : "Needs Support"),
          };
        });
      } else if (examResults.length > 0) {
        subjectItems = examResults.map((er) => {
          const pct = er.maxMarks > 0 ? (er.totalMarks / er.maxMarks) * 100 : 0;
          const match = isSchool
            ? resolveGradeFromScales(pct, gradingScales, minPassPercentage)
            : {
                grade: calculateGradeLetter(pct),
                gradePoint: 0,
                isPassing: pct >= 33,
                description: null,
              };
          return {
            subjectId: er.subjectId,
            subjectName: er.subject?.name || "Subject",
            subjectCode: er.subject?.code || "SUB",
            maxMarks: er.maxMarks,
            marksObtained: er.totalMarks,
            percentage: Math.round(pct * 10) / 10,
            grade: er.grade || match.grade,
            ...(isSchool ? { gradePoint: match.gradePoint } : {}),
            isPassed: isSchool ? Boolean(er.isPassed && match.isPassing) : Boolean(er.isPassed),
            remarks: match.isPassing ? "Pass" : "Needs Review",
          };
        });
      }

      const totalMax = subjectItems.reduce((acc, s) => acc + (s.maxMarks || 0), 0);
      const totalObtained = subjectItems.reduce((acc, s) => acc + (s.marksObtained || 0), 0);
      const overallPercentage =
        totalMax > 0 ? Math.round((totalObtained / totalMax) * 1000) / 10 : 0;
      const overallMatch =
        subjectItems.length > 0
          ? isSchool
            ? resolveGradeFromScales(overallPercentage, gradingScales, minPassPercentage)
            : {
                grade: calculateGradeLetter(overallPercentage),
                gradePoint: 0,
                isPassing: overallPercentage >= 33,
                description: null,
              }
          : null;

      const allSubjectsPassed =
        subjectItems.length > 0 && subjectItems.every((s) => s.isPassed !== false);
      const resultStatus =
        subjectItems.length === 0
          ? "PENDING"
          : (isSchool ? overallMatch?.isPassing && allSubjectsPassed : overallPercentage >= 33)
            ? "PASSED"
            : "NEEDS_IMPROVEMENT";

      const attCalc = calculateAttendance(
        attByStudent.get(student.id) || [],
        exclusions
          ? {
              holidayDates: exclusions.holidayDates,
              weekendDays: exclusions.weekendDays,
            }
          : undefined
      );

      const primaryClass = student.enrollments[0]?.class;

      return {
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName || ""}`.trim(),
        admissionNumber: student.admissionNumber || student.rollNumber || "N/A",
        rollNumber: student.rollNumber || "N/A",
        divisionName: student.currentDivision?.name || "School Division",
        divisionType: student.currentDivision?.type || "SCHOOL",
        className: primaryClass?.name || primaryClass?.gradeLevel || "Grade Standard",
        gradeLevel: primaryClass?.gradeLevel || "Grade",
        stream: primaryClass?.stream || null,
        termName: effectiveTermName,
        academicYear: student.enrollments[0]?.academicYearId || "Current",
        subjects: subjectItems,
        totals: {
          maxMarks: totalMax,
          obtainedMarks: totalObtained,
          percentage: overallPercentage,
          overallGrade: overallMatch ? overallMatch.grade : "N/A",
          resultStatus,
          rank: null as number | null,
        },
        attendance: {
          workingDays: attCalc.countableSessions,
          presentDays: Math.round(attCalc.attendedCredits),
          percentage: attCalc.percentage,
        },
        teacherRemarks:
          subjectItems.length === 0
            ? "Assessment marks pending entry."
            : overallPercentage >= 80
              ? "Excellent performance throughout the term."
              : overallPercentage >= minPassPercentage
                ? "Steady academic progress."
                : "Requires additional support and remedial practice.",
      };
    });

    if (isSchool && showRankOnReportCard) {
      const rankPool = rawCards
        .filter((c) => c.totals.resultStatus === "PASSED")
        .sort((a, b) => b.totals.percentage - a.totals.percentage);
      rankPool.forEach((card, idx) => {
        card.totals.rank = idx + 1;
      });
    }

    return NextResponse.json({
      success: true,
      termName: effectiveTermName,
      ...(isSchool
        ? {
            policy: {
              minPassPercentage,
              showRankOnReportCard,
              iaWeightage: Number(schoolPolicy?.iaWeightage ?? 20),
              examWeightage: Number(schoolPolicy?.examWeightage ?? 80),
              usesCustomScale: gradingScales.length > 0,
            },
          }
        : {}),
      data: rawCards,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const context = await resolveDivisionContext(req);
    await requireWriteReq(req, context.institutionId);
    const institutionId = context.institutionId;
    const body = await req.json();

    const { studentId, termName, subjectScores, generalRemarks } = body;

    if (!studentId || !Array.isArray(subjectScores) || subjectScores.length === 0) {
      return NextResponse.json(
        { success: false, error: "studentId and subjectScores array are required." },
        { status: 400 }
      );
    }

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      include: {
        enrollments: { where: { status: "ACTIVE" }, take: 1 },
      },
    });

    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in authenticated institution." },
        { status: 404 }
      );
    }

    const enrollmentId = student.enrollments[0]?.id;
    if (!enrollmentId) {
      return NextResponse.json(
        { success: false, error: "Student has no active enrollment to link assessment records." },
        { status: 400 }
      );
    }

    const subjectIds = Array.from(
      new Set(
        subjectScores
          .map((s: any) => (typeof s?.subjectId === "string" ? s.subjectId.trim() : ""))
          .filter(Boolean)
      )
    );
    if (subjectIds.length > 0) {
      const validSubjects = await db.subject.findMany({
        where: { id: { in: subjectIds }, institutionId },
        select: { id: true },
      });
      const validSet = new Set(validSubjects.map((s) => s.id));
      const invalidSubjectId = subjectIds.find((id) => !validSet.has(id));
      if (invalidSubjectId) {
        return NextResponse.json(
          { success: false, error: "One or more subjects do not belong to the authenticated institution." },
          { status: 403 }
        );
      }
    }

    const effectiveAssessmentName = `${termName || "Term 1"} Examination`;

    const createdRecords = await db.$transaction(async (tx) => {
      const records = [];
      for (const score of subjectScores) {
        const record = await tx.assessmentRecord.create({
          data: {
            institutionId,
            studentId,
            enrollmentId,
            subjectId: score.subjectId,
            assessmentName: effectiveAssessmentName,
            maxMarks: Number(score.maxMarks || 100),
            marksObtained: Number(score.marksObtained || 0),
            remarks: score.remarks || generalRemarks || null,
            conductedDate: new Date(),
          },
        });
        records.push(record);
      }
      return records;
    });

    return NextResponse.json(
      {
        success: true,
        message: `Saved ${createdRecords.length} term assessment records successfully.`,
        data: {
          studentId,
          assessmentName: effectiveAssessmentName,
          recordCount: createdRecords.length,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}
