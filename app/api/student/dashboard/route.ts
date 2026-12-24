import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import { detectHostelSchemaCapabilities } from "@/lib/services/institution-admin.service";
import {
  calculateAttendance,
  calculateSubjectWiseAttendance,
  RawAttendanceRecord,
} from "@/lib/services/attendance-calculator";
import { filterPublishedExamResultsForStudent } from "@/lib/services/section-results.service";
import { filterVisiblePlatformAnnouncements } from "@/lib/services/notification.service";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    let requestedStudentId =
      url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId && session.role === "STUDENT") {
      const studentRec = await db.student.findFirst({
        where: { userId: session.userId },
        select: { id: true },
      });
      if (studentRec) {
        requestedStudentId = studentRec.id;
        session.studentId = studentRec.id;
      }
    }

    if (!requestedStudentId) {
      return NextResponse.json(
        { success: false, error: "No student ID provided or associated." },
        { status: 400 }
      );
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    // 1. Student details and enrollment
    const student = await db.student.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        institutionId: true,
        firstName: true,
        lastName: true,
        fullName: true,
        rollNumber: true,
        admissionNumber: true,
        currentSemester: true,
        currentSection: true,
        currentDivisionId: true,
        institution: {
          select: {
            id: true,
            name: true,
            code: true,
            slug: true,
            address: true,
            phone: true,
            email: true,
            website: true,
            city: true,
            state: true,
            country: true,
          },
        },
        enrollments: {
          select: {
            divisionId: true,
            status: true,
            isPrimary: true,
            course: { select: { name: true } },
            academicYear: { select: { name: true } },
            class: { select: { name: true } },
            division: { select: { id: true, name: true, code: true, type: true } },
          },
          orderBy: { enrolledDate: "desc" },
        },
      },
    });

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    if (student.enrollments && student.enrollments.length > 1) {
      student.enrollments.sort((a: any, b: any) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));
    }

    const requestedDivisionId =
      url.searchParams.get("divisionId") ||
      req.headers.get("x-division-id") ||
      req.cookies.get("sst_active_division")?.value;

    let activeEnrollment = student.enrollments.find(
      (e) => e.status === "ACTIVE" && requestedDivisionId && e.divisionId === requestedDivisionId
    );

    if (!activeEnrollment) {
      activeEnrollment =
        student.enrollments.find((e) => e.status === "ACTIVE" && e.isPrimary) ||
        student.enrollments.find((e) => e.status === "ACTIVE") ||
        student.enrollments[0];
    }
    const courseName = activeEnrollment?.course?.name || "";
    const academicYearName = activeEnrollment?.academicYear?.name || "";

    // Execute independent student dashboard queries concurrently to eliminate database waterfalls
    const currentDay = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date().getDay()];

    const [
      allAttendance,
      todaySlots,
      feeSummary,
      upcomingExams,
      activeAssignments,
      notifications,
      filteredResults,
      hostelAllocation,
      quizzes,
      studyMaterials,
      internalAssessments,
      standingRecord,
    ] = await Promise.all([
      // 2. Attendance summary (bounded to latest 500 records)
      db.attendanceRecord.findMany({
        where: { studentId, institutionId: session.institutionId },
        select: {
          id: true,
          studentId: true,
          institutionId: true,
          subjectId: true,
          date: true,
          status: true,
          remarks: true,
          recordedAt: true,
          periodNumber: true,
          subject: { select: { code: true, name: true } },
        },
        orderBy: { date: "desc" },
        take: 500,
      }),
      // 3. Timetable for current day
      db.timetableSlot.findMany({
        where: {
          institutionId: session.institutionId,
          semester: student.currentSemester,
          section: student.currentSection,
          dayOfWeek: (currentDay === "SUNDAY" ? "MONDAY" : currentDay) as any,
        },
        select: {
          id: true,
          startTime: true,
          endTime: true,
          roomNumber: true,
          subject: { select: { code: true, name: true } },
          teacher: { select: { user: { select: { fullName: true } } } },
        },
        orderBy: { startTime: "asc" },
        take: 50,
      }),
      // 4. Fees summary (SQL aggregate avoids unbounded row fetch)
      db.feeInvoice.aggregate({
        where: { studentId, institutionId: session.institutionId },
        _sum: { outstandingAmount: true, paidAmount: true },
      }),
      // 5. Upcoming Examinations
      db.examSchedule.findMany({
        where: {
          institutionId: session.institutionId,
          semester: student.currentSemester,
          isPublished: true,
        },
        select: {
          id: true,
          title: true,
          examType: true,
          startDate: true,
          endDate: true,
          slots: { select: { id: true } },
          admitCards: { where: { studentId }, select: { id: true } },
        },
        take: 2,
      }),
      // 6. Active assignments
      db.assignment.findMany({
        where: {
          institutionId: session.institutionId,
          subject: { semester: student.currentSemester },
        },
        select: {
          id: true,
          title: true,
          dueDate: true,
          subject: { select: { name: true } },
          submissions: { where: { studentId }, select: { status: true } },
        },
        orderBy: { dueDate: "asc" },
        take: 5,
      }),
      // 7. Recent notifications (tenant-scoped)
      db.notificationRecipient.findMany({
        where: {
          userId: session.userId,
          isRead: false,
          notification: {
            institutionId: session.institutionId,
          },
        },
        select: {
          id: true,
          notification: {
            select: {
              id: true,
              institutionId: true,
              title: true,
              message: true,
              category: true,
              createdAt: true,
            },
          },
        },
        orderBy: { notification: { createdAt: "desc" } },
        take: 5,
      }),
      // 8. Exam Results & Dynamic CGPA Calculation (ONLY published examination schedules & published section results)
      db.examResult.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
          examSchedule: { isPublished: true },
        },
        select: {
          id: true,
          examScheduleId: true,
          subjectId: true,
          grade: true,
          gradePoint: true,
          credits: true,
          totalMarks: true,
          isPassed: true,
          subject: { select: { code: true, name: true } },
          examSchedule: { select: { isPublished: true } },
        },
        orderBy: { publishedAt: "desc" },
        take: 200,
      }).then((results) =>
        filterPublishedExamResultsForStudent({
          institutionId: session.institutionId,
          semester: student.currentSemester,
          section: student.currentSection,
          results,
        })
      ),
      // 9. Active hostel allocation (if any) - schema-aware query
      (async () => {
        const caps = await detectHostelSchemaCapabilities(db);
        if (caps.hostelAllocationExtended) {
          // New schema: bedId, roomId, status, vacatedDate
          return db.hostelAllocation.findUnique({
            where: { studentId },
            select: {
              id: true,
              bedId: true,
              roomId: true,
              status: true,
              allocatedDate: true,
              vacatedDate: true,
              bed: {
                select: {
                  id: true,
                  bedNumber: true,
                  room: {
                    select: {
                      id: true,
                      roomNumber: true,
                      block: { select: { id: true, name: true } },
                    },
                  },
                },
              },
            },
          });
        } else {
          // Legacy schema: hostelName, roomNumber, bedNumber, wardenName, wardenContact
          const rows = await db.$queryRaw<any[]>`
            SELECT
              id,
              "institutionId",
              "studentId",
              "hostelName",
              "roomNumber",
              "bedNumber",
              "wardenName",
              "wardenContact",
              "allocatedDate"
            FROM "hostel_allocations"
            WHERE "studentId" = ${studentId}
            LIMIT 1
          `;
          return rows[0] || null;
        }
      })(),
      // 10. Recent quizzes for student's semester
      db.quiz.findMany({
        where: {
          institutionId: session.institutionId,
          subject: { semester: student.currentSemester },
        },
        select: {
          id: true,
          title: true,
          durationMinutes: true,
          totalPoints: true,
          createdAt: true,
          subject: { select: { code: true, name: true } },
          attempts: { where: { studentId }, select: { id: true, score: true } },
          _count: { select: { questions: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      // 11. Recent study materials for student's semester
      db.lmsCourseMaterial.findMany({
        where: {
          institutionId: session.institutionId,
          subject: { semester: student.currentSemester },
        },
        select: {
          id: true,
          title: true,
          fileType: true,
          fileUrl: true,
          unitNumber: true,
          uploadedAt: true,
          subject: { select: { code: true, name: true } },
        },
        orderBy: { uploadedAt: "desc" },
        take: 5,
      }),
      // 12. Recent internal assessments for student
      db.assessmentRecord.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
        },
        select: {
          id: true,
          assessmentName: true,
          maxMarks: true,
          marksObtained: true,
          weightage: true,
          conductedDate: true,
          subject: { select: { code: true, name: true } },
        },
        orderBy: { conductedDate: "desc" },
        take: 5,
      }),
      // 9. Class Teacher Standing Tag & Remark
      db.approvalRequest.findFirst({
        where: {
          id: `apr-standing-${studentId}`,
          institutionId: session.institutionId,
          requestType: "SECTION_STANDING",
        },
        select: { requestedDataJson: true },
      }),
    ]);

    const attendanceItems: RawAttendanceRecord[] = allAttendance.map((a) => ({
      id: a.id,
      studentId: a.studentId,
      institutionId: a.institutionId,
      subjectId: a.subjectId,
      subjectCode: a.subject?.code || "SUB",
      subjectName: a.subject?.name || "Subject",
      date: a.date,
      status: a.status,
      remarks: a.remarks,
      recordedAt: a.recordedAt,
      periodNumber: (a as any).periodNumber ?? 1,
    }));

    const attendanceCalc = calculateAttendance(attendanceItems);
    const subjectWiseAttendance = calculateSubjectWiseAttendance(attendanceItems);

    const totalOutstanding = Number(feeSummary?._sum?.outstandingAmount || 0);
    const totalPaid = Number(feeSummary?._sum?.paidAmount || 0);

    const totalCredits = filteredResults.reduce((sum, r) => sum + r.credits, 0);
    const totalWeightedPoints = filteredResults.reduce((sum, r) => sum + r.gradePoint * r.credits, 0);
    const dynamicCgpa = totalCredits > 0 ? parseFloat((totalWeightedPoints / totalCredits).toFixed(2)) : 0.0;

    const recentResults = filteredResults.slice(0, 4);

    const isParent = session.role === "PARENT";

    const visibleNotifications = await filterVisiblePlatformAnnouncements(
      notifications.map((recipient) => recipient.notification).filter(Boolean),
      session.institutionId,
    );
    const visibleNotificationIds = new Set(visibleNotifications.map((notification) => notification.id));

    return NextResponse.json({
      success: true,
      data: {
        isParent,
        student: {
          id: student.id,
          firstName: student.firstName,
          lastName: student.lastName,
          fullName: `${student.firstName} ${student.lastName || ""}`.trim() || student.fullName,
          rollNumber: student.rollNumber,
          admissionNumber: student.admissionNumber,
          currentSemester: student.currentSemester,
          currentSection: student.currentSection,
          course: courseName,
          academicYear: academicYearName,
          institutionId: student.institutionId,
          currentDivisionId: activeEnrollment?.divisionId || student.currentDivisionId,
          activeDivision: activeEnrollment?.division || null,
          className: activeEnrollment?.class?.name || null,
        },
        institution: student.institution,
        attendanceSummary: {
          totalClasses: attendanceCalc.countableSessions,
          totalRecords: attendanceCalc.totalRecords,
          attendedClasses: attendanceCalc.attendedCredits,
          absentClasses: attendanceCalc.statusCounts.absent,
          lateClasses: attendanceCalc.statusCounts.late,
          onDutyClasses: attendanceCalc.statusCounts.onDuty,
          attendancePercentage: attendanceCalc.percentage,
          formattedPercentage: attendanceCalc.formattedPercentage,
          hasData: attendanceCalc.hasData,
          displayState: attendanceCalc.displayState,
          displayLabel: attendanceCalc.displayLabel,
          isEligible: attendanceCalc.isEligible,
        },
        subjectWiseAttendance,
        todaySchedule: todaySlots.map((s) => ({
          id: s.id,
          startTime: s.startTime,
          endTime: s.endTime,
          roomNumber: s.roomNumber,
          subjectCode: (s as any).subject?.code ?? "SUB",
          subjectName: (s as any).subject?.name ?? "Subject",
          teacherName: (s as any).teacher?.user?.fullName || "Faculty",
        })),
        feeSummary: {
          totalOutstanding,
          totalPaid,
          hasDue: totalOutstanding > 0,
        },
        // Final examinations are accessible only to students per institutional policy
        upcomingExams: isParent
          ? []
          : upcomingExams.map((e) => ({
              id: e.id,
              title: e.title,
              examType: e.examType,
              startDate: e.startDate,
              endDate: e.endDate,
              slotsCount: e.slots.length,
              hasHallTicket: e.admitCards.length > 0,
            })),
        assignments: activeAssignments.map((a) => {
          const latestStatus = a.submissions?.[0]?.status || "PENDING";
          return {
            id: a.id,
            title: a.title,
            subjectName: a.subject?.name || "Subject",
            dueDate: a.dueDate,
            isSubmitted:
              Array.isArray(a.submissions) &&
              a.submissions.some((s) => s.status.toUpperCase() !== "PENDING"),
            status: latestStatus,
          };
        }),
        notifications: notifications
          .filter((n) => n && n.notification && visibleNotificationIds.has(n.notification.id))
          .map((n) => ({
            id: n.id,
            title: n.notification.title,
            message: n.notification.message,
            category: n.notification.category,
            createdAt: n.notification.createdAt,
          })),
        recentResults: isParent
          ? []
          : recentResults.map((r) => ({
              id: r.id,
              subjectCode: r.subject?.code || "SUB",
              subjectName: r.subject?.name || "Subject",
              grade: r.grade,
              totalMarks: r.totalMarks,
              isPassed: r.isPassed,
            })),
        cgpa: isParent ? undefined : dynamicCgpa,
        standing: (() => {
          if (!standingRecord?.requestedDataJson) return null;
          try {
            const parsed = JSON.parse(standingRecord.requestedDataJson);
            return parsed?.standing
              ? {
                  standing: parsed.standing,
                  remark: parsed.remark || null,
                  updatedBy: parsed.updatedBy || null,
                  updatedAt: parsed.updatedAt || null,
                }
              : null;
          } catch {
            return null;
          }
        })(),
        hostelAllocation: hostelAllocation
          ? (() => {
              // Check if it's new schema (has bedId) or legacy schema (has hostelName)
              if ("bedId" in hostelAllocation && hostelAllocation.bedId) {
                // New schema
                const bed = hostelAllocation.bed;
                const room = bed?.room;
                const block = room?.block;
                return {
                  id: hostelAllocation.id,
                  hostelName: block?.name || "Hostel",
                  roomNumber: room?.roomNumber || "N/A",
                  bedNumber: bed?.bedNumber || "N/A",
                  wardenName: "Warden",
                  wardenContact: "",
                  allocatedDate: hostelAllocation.allocatedDate,
                  status: hostelAllocation.status,
                  vacatedDate: hostelAllocation.vacatedDate,
                };
              } else {
                // Legacy schema
                return {
                  id: hostelAllocation.id,
                  hostelName: hostelAllocation.hostelName || "Hostel",
                  roomNumber: hostelAllocation.roomNumber || "N/A",
                  bedNumber: hostelAllocation.bedNumber || "N/A",
                  wardenName: hostelAllocation.wardenName || "Warden",
                  wardenContact: hostelAllocation.wardenContact || "",
                  allocatedDate: hostelAllocation.allocatedDate,
                  status: "ACTIVE",
                  vacatedDate: null,
                };
              }
            })()
          : null,
        quizzes: quizzes.map((q) => {
          const attempt = q.attempts?.[0];
          return {
            id: q.id,
            title: q.title,
            subjectCode: q.subject?.code || "SUB",
            subjectName: q.subject?.name || "Subject",
            durationMinutes: q.durationMinutes,
            totalPoints: q.totalPoints,
            questionCount: q._count?.questions || 0,
            isAttempted: Boolean(attempt),
            score: attempt?.score ?? null,
            createdAt: q.createdAt,
          };
        }),
        studyMaterials: studyMaterials.map((m) => ({
          id: m.id,
          title: m.title,
          fileType: m.fileType,
          fileUrl: m.fileUrl,
          unitNumber: m.unitNumber,
          subjectCode: m.subject?.code || "SUB",
          subjectName: m.subject?.name || "Subject",
          uploadedAt: m.uploadedAt,
        })),
        internalAssessments: internalAssessments.map((ia) => ({
          id: ia.id,
          title: ia.assessmentName,
          subjectCode: ia.subject?.code || "SUB",
          subjectName: ia.subject?.name || "Subject",
          maxMarks: ia.maxMarks,
          marksObtained: ia.marksObtained,
          weightage: ia.weightage,
          conductedDate: ia.conductedDate,
        })),
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    const status =
      err.name === "UnauthorizedError"
        ? 401
        : err.name === "ForbiddenError"
        ? 403
        : 500;
    return NextResponse.json(
      { success: false, error: err.message || "Failed to load dashboard" },
      { status }
    );
  }
}
