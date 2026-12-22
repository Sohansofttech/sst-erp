import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { assertStudentPasswordChanged, authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import { sendNotification } from "@/lib/services/notification.service";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const student = await db.student.findUnique({
      where: { id: studentId },
      select: { currentSemester: true, currentSection: true },
    });

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    // Fetch materials, assignments, quizzes, and companion metadata concurrently
    const [materials, assignments, quizzes, metaRequests] = await Promise.all([
      // 1. Study Materials for student's subjects
      db.lmsCourseMaterial.findMany({
        where: {
          institutionId: session.institutionId,
          subject: { semester: student.currentSemester },
        },
        include: { subject: true },
        orderBy: [{ subject: { code: "asc" } }, { uploadedAt: "desc" }],
        take: 200,
      }),
      // 2. Assignments
      db.assignment.findMany({
        where: {
          institutionId: session.institutionId,
          subject: { semester: student.currentSemester },
        },
        include: {
          subject: true,
          submissions: { where: { studentId } },
        },
        orderBy: { dueDate: "asc" },
        take: 200,
      }),
      // 3. Quizzes
      db.quiz.findMany({
        where: {
          institutionId: session.institutionId,
          subject: { semester: student.currentSemester },
        },
        include: {
          subject: true,
          questions: { orderBy: { id: "asc" } },
          attempts: { where: { studentId } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      // 4. Companion config metadata for Quiz / LMS / Assignments
      db.approvalRequest.findMany({
        where: {
          institutionId: session.institutionId,
          requestType: { in: ["QUIZ_CONFIG", "LMS_MATERIAL_META", "ASSIGNMENT_META"] },
        },
        select: { requestType: true, status: true, requestedDataJson: true },
        take: 500,
      }),
    ]);

    const lmsMeta = new Map<string, any>();
    const asgMeta = new Map<string, any>();
    const quizMeta = new Map<string, any>();
    for (const reqRow of metaRequests) {
      try {
        const parsed = JSON.parse(reqRow.requestedDataJson);
        if (reqRow.requestType === "LMS_MATERIAL_META" && parsed?.materialId) {
          lmsMeta.set(parsed.materialId, parsed);
        } else if (reqRow.requestType === "ASSIGNMENT_META" && parsed?.assignmentId) {
          asgMeta.set(parsed.assignmentId, parsed);
        } else if (reqRow.requestType === "QUIZ_CONFIG" && parsed?.quizId) {
          quizMeta.set(parsed.quizId, { ...parsed, dbStatus: reqRow.status });
        }
      } catch {}
    }

    const studentSectionNorm = (student.currentSection || "A").toUpperCase();
    const visibleMaterials = materials.filter((m) => {
      const meta = lmsMeta.get(m.id);
      if (meta?.isPublished === false) return false;
      if (meta?.section && !String(meta.section).includes("&") && String(meta.section).toUpperCase() !== studentSectionNorm) {
        return false;
      }
      return true;
    });

    const visibleAssignments = assignments.filter((a) => {
      const meta = asgMeta.get(a.id);
      if (meta?.status === "draft") return false;
      if (meta?.section && String(meta.section).toUpperCase() !== studentSectionNorm) {
        return false;
      }
      return true;
    });

    const visibleQuizzes = quizzes.filter((q) => {
      const cfg = quizMeta.get(q.id);
      const effectiveStatus = String(cfg?.status || cfg?.dbStatus || "published").toLowerCase();
      if (effectiveStatus === "draft") return false;
      if (cfg?.section && String(cfg.section).toUpperCase() !== studentSectionNorm) {
        return false;
      }
      return true;
    });

    const isSchool = await isSchoolInstitutionId(session.institutionId);

    return NextResponse.json({
      success: true,
      data: {
        materials: visibleMaterials.map((m) => {
          const allowDownload = isSchool
            ? Boolean(m.allowDownload ?? lmsMeta.get(m.id)?.allowDownload ?? true)
            : true;
          return {
            id: m.id,
            title: m.title,
            description: m.description,
            fileUrl: allowDownload ? m.fileUrl : null,
            fileType: m.fileType,
            unitNumber: m.unitNumber,
            ...(isSchool ? { allowDownload } : {}),
            subjectCode: m.subject.code,
            subjectName: m.subject.name,
            uploadedAt: m.uploadedAt,
          };
        }),
        assignments: visibleAssignments.map((a) => ({
          id: a.id,
          title: a.title,
          description: a.description,
          dueDate: a.dueDate,
          totalPoints: a.totalPoints,
          attachmentUrl: a.attachmentUrl,
          ...(isSchool
            ? { allowResubmission: Boolean(a.allowResubmission ?? asgMeta.get(a.id)?.allowResubmission ?? false) }
            : {}),
          subjectCode: a.subject.code,
          subjectName: a.subject.name,
          submission: a.submissions[0] || null,
        })),
        quizzes: visibleQuizzes.map((q) => {
          const cfg = quizMeta.get(q.id);
          const qMeta = cfg?.questionMeta || {};
          const effectiveStatus = String(cfg?.status || cfg?.dbStatus || "published").toLowerCase();
          return {
            id: q.id,
            title: q.title,
            description: cfg?.description || null,
            status: effectiveStatus,
            scheduledAt: cfg?.scheduledAt || null,
            closesAt: cfg?.closesAt || null,
            durationMinutes: q.durationMinutes,
            totalPoints: q.totalPoints,
            subjectCode: q.subject.code,
            subjectName: q.subject.name,
            questionCount: q.questions.length,
            questions: q.questions.map((qn) => {
              const questionType =
                qMeta[qn.id]?.questionType ||
                (!qn.optionA && !qn.optionB && !qn.optionC && !qn.optionD ? "short_answer" : "mcq");
              return {
                id: qn.id,
                questionText: qn.questionText,
                questionType,
                optionA: qn.optionA,
                optionB: qn.optionB,
                optionC: qn.optionC,
                optionD: qn.optionD,
                points: qn.points,
              };
            }),
            attempt: q.attempts[0] || null,
          };
        }),
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch LMS data" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    assertStudentPasswordChanged(session);
    if (session.role !== "STUDENT" || !session.studentId) {
      return NextResponse.json(
        { success: false, error: "Only students may submit assignments or quizzes." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { type, assignmentId, textContent, fileUrl, quizId, answers } = body;

    if (type === "ASSIGNMENT_SUBMISSION") {
      if (!assignmentId) {
        return NextResponse.json({ success: false, error: "Assignment ID required" }, { status: 400 });
      }

      const assignment = await db.assignment.findFirst({
        where: { id: assignmentId, institutionId: session.institutionId },
        include: { subject: { select: { id: true, name: true } } },
      });
      if (!assignment) {
        return NextResponse.json(
          { success: false, error: "Assignment not found in your institution." },
          { status: 404 }
        );
      }

      const existingSub = await db.assignmentSubmission.findUnique({
        where: {
          assignmentId_studentId: {
            assignmentId,
            studentId: session.studentId,
          },
        },
        select: { status: true },
      });

      const isSchool = await isSchoolInstitutionId(session.institutionId);
      if (isSchool && existingSub && existingSub.status !== "PENDING" && !assignment.allowResubmission) {
        return NextResponse.json(
          { success: false, error: "Resubmission is disabled for this assignment." },
          { status: 403 }
        );
      }

      const isLate = new Date() > new Date(assignment.dueDate);
      const submissionStatus = isLate ? "LATE" : "SUBMITTED";
      const submission = await db.assignmentSubmission.upsert({
        where: {
          assignmentId_studentId: {
            assignmentId,
            studentId: session.studentId,
          },
        },
        update: {
          textContent: textContent || undefined,
          fileUrl: fileUrl || undefined,
          submittedAt: new Date(),
          status: submissionStatus,
          score: null,
          feedback: null,
        },
        create: {
          institutionId: session.institutionId,
          assignmentId,
          studentId: session.studentId,
          textContent: textContent || undefined,
          fileUrl: fileUrl || undefined,
          status: submissionStatus,
        },
      });

      // Notify subject teachers in the same institution (non-blocking)
      try {
        const subjectSlots = await db.timetableSlot.findMany({
          where: {
            institutionId: session.institutionId,
            subjectId: assignment.subjectId,
            teacherId: { not: null },
          },
          select: { teacher: { select: { userId: true } } },
        });
        const teacherUserIds = Array.from(
          new Set(subjectSlots.map((s) => s.teacher?.userId).filter(Boolean) as string[])
        );
        if (teacherUserIds.length > 0) {
          await sendNotification({
            institutionId: session.institutionId,
            title: `Assignment Submitted: ${assignment.title}`,
            message: `${session.fullName || "A student"} submitted "${assignment.title}" (${assignment.subject?.name || "Coursework"}) [${submissionStatus}].`,
            category: "ACADEMIC",
            audienceRole: "TEACHER",
            recipientUserIds: teacherUserIds,
          });
        }
      } catch {}

      return NextResponse.json({
        success: true,
        message: isLate ? "Assignment submitted (marked Late)." : "Assignment submitted successfully.",
        data: submission,
      });
    }

    if (type === "QUIZ_SUBMIT") {
      if (!quizId || !answers) {
        return NextResponse.json({ success: false, error: "Quiz ID and answers required" }, { status: 400 });
      }

      const [quiz, quizCfg, existingAttempt] = await Promise.all([
        db.quiz.findFirst({
          where: { id: quizId, institutionId: session.institutionId },
          include: { questions: true },
        }),
        db.approvalRequest.findFirst({
          where: {
            id: `quiz-cfg-${quizId}`,
            institutionId: session.institutionId,
            requestType: "QUIZ_CONFIG",
          },
          select: { status: true, requestedDataJson: true },
        }),
        db.quizAttempt.findFirst({
          where: {
            quizId,
            studentId: session.studentId,
            institutionId: session.institutionId,
          },
          select: { id: true },
        }),
      ]);

      if (!quiz) {
        return NextResponse.json({ success: false, error: "Quiz not found" }, { status: 404 });
      }

      if (existingAttempt) {
        return NextResponse.json(
          { success: false, error: "You have already submitted an attempt for this quiz." },
          { status: 409 }
        );
      }

      let cfgParsed: any = {};
      if (quizCfg?.requestedDataJson) {
        try {
          cfgParsed = JSON.parse(quizCfg.requestedDataJson);
        } catch {}
      }
      const cfgStatus = String(cfgParsed?.status || quizCfg?.status || "published").toLowerCase();
      if (cfgStatus === "closed" || cfgStatus === "draft") {
        return NextResponse.json(
          { success: false, error: "This quiz is currently closed for submissions." },
          { status: 403 }
        );
      }

      let score = 0;
      const optionKeyToText = (q: any, letter: string): string => {
        const up = letter.toUpperCase();
        if (up === "A") return (q.optionA || "").trim();
        if (up === "B") return (q.optionB || "").trim();
        if (up === "C") return (q.optionC || "").trim();
        if (up === "D") return (q.optionD || "").trim();
        return "";
      };

      quiz.questions.forEach((q) => {
        const submitted = String(answers[q.id] ?? "").trim();
        const correct = String(q.correctOption ?? "").trim();
        if (!submitted || !correct) return;
        const isLetterMatch = submitted.toUpperCase() === correct.toUpperCase();
        const submittedOptionText = optionKeyToText(q, submitted);
        const isTextMatch =
          submitted.toLowerCase() === correct.toLowerCase() ||
          (submittedOptionText.length > 0 &&
            submittedOptionText.toLowerCase() === correct.toLowerCase());
        if (isLetterMatch || isTextMatch) {
          score += q.points;
        }
      });

      const attempt = await db.quizAttempt.create({
        data: {
          institutionId: session.institutionId,
          quizId,
          studentId: session.studentId,
          score,
          answersJson: JSON.stringify(answers),
        },
      });

      return NextResponse.json({
        success: true,
        message: `Quiz completed. Your score: ${score} / ${quiz.totalPoints}`,
        data: attempt,
      });
    }

    return NextResponse.json({ success: false, error: "Invalid submission type" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}
