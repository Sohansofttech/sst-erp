import { NextRequest, NextResponse } from "next/server";
import { getAuthErrorStatus, requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import {
  buildStudentFeeProjection,
  parseConcessionsFromAuditLogs,
} from "@/lib/utils/student-portal";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    let requestedStudentId =
      url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId && session.role === "STUDENT") {
      const studentRec = await db.student.findFirst({
        where: { userId: session.userId, institutionId: session.institutionId },
        select: { id: true },
      });
      if (studentRec) {
        requestedStudentId = studentRec.id;
        session.studentId = studentRec.id;
      }
    }

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const [student, invoices, payments, structureSetting] = await Promise.all([
      db.student.findFirst({
        where: {
          id: studentId,
          institutionId: session.institutionId,
        },
        include: {
          institution: { select: { id: true, name: true, code: true } },
          user: { select: { fullName: true, email: true, phone: true, avatarUrl: true } },
          currentCourse: true,
          currentAcademicYear: true,
          currentClass: true,
          enrollments: {
            include: {
              course: true,
              academicYear: true,
              class: true,
              division: { select: { id: true, name: true, code: true, type: true } },
            },
            orderBy: { semester: "desc" },
          },
        },
      }),
      db.feeInvoice.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
        },
        include: {
          items: true,
          enrollment: {
            select: {
              academicYear: { select: { name: true } },
              course: { select: { name: true } },
              semester: true,
            },
          },
        },
        orderBy: { dueDate: "asc" },
      }),
      db.feePayment.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
        },
        include: {
          receipt: true,
          invoice: { select: { invoiceNumber: true, title: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.platformSetting.findUnique({
        where: { key: `fee_structures:${session.institutionId}` },
      }).catch(() => null),
    ]);

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    const verifiedPayments = payments.filter(
      (payment) => payment.status === "SUCCESS" && payment.backendVerified
    );
    const totalPaid = verifiedPayments.reduce((sum, payment) => sum + Number(payment.amount), 0);
    const storedStructures = Array.isArray(structureSetting?.value)
      ? structureSetting.value as Array<{
          id: string;
          name: string;
          amount: number;
          courseId?: string | null;
          academicYearId?: string | null;
          semester?: number | null;
          items?: Array<{ description: string; amount: number }>;
        }>
      : [];
    const feeStructures = storedStructures.filter((structure) =>
      (!structure.courseId || structure.courseId === student?.currentCourseId) &&
      (!structure.academicYearId || structure.academicYearId === student?.currentAcademicYearId) &&
      (structure.semester == null || structure.semester === student?.currentSemester)
    );

    const invoiceIds = invoices.map((inv) => inv.id);
    const concessionLogs =
      invoiceIds.length > 0
        ? await db.auditLog.findMany({
            where: {
              institutionId: session.institutionId,
              action: "FEE_CONCESSION_APPLIED",
              entityType: "FEE_INVOICE",
              entityId: { in: invoiceIds },
            },
            select: {
              id: true,
              entityId: true,
              newValuesJson: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          })
        : [];

    const concessions = parseConcessionsFromAuditLogs(concessionLogs, invoices);
    const data = buildStudentFeeProjection({
      institutionName: session.institutionName,
      institution: student.institution,
      student,
      invoices,
      payments,
      concessions,
    });

    const feeStructuresData = feeStructures.map((structure) => ({
      id: structure.id,
      name: structure.name,
      amount: Number(structure.amount),
      academicYear: student.currentAcademicYear?.name || null,
      course: student.currentCourse?.name || null,
      semester: structure.semester ?? student.currentSemester ?? null,
      items: Array.isArray(structure.items) ? structure.items : [],
    }));

    const invoiceProjection = new Map(data.invoices.map((invoice) => [invoice.id, invoice]));
    const invoicesWithEnrollment = invoices.map((invoice) => ({
      ...invoiceProjection.get(invoice.id),
      academicYear: invoice.enrollment?.academicYear?.name || null,
      course: invoice.enrollment?.course?.name || null,
      semester: invoice.enrollment?.semester ?? null,
    }));

    return NextResponse.json(
      {
        success: true,
        data: {
          ...data,
          summary: { ...data.summary, totalPaid },
          feeStructures: feeStructuresData,
          invoices: invoicesWithEnrollment,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to fetch fee details",
      },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
