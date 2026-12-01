import { NextRequest, NextResponse } from "next/server";
import { getAuthErrorStatus, requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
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

    // Fetch invoices and payments concurrently to optimize response time
    const [invoices, payments, student, structureSetting] = await Promise.all([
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
      db.student.findUnique({
        where: { id: studentId },
        select: {
          currentCourseId: true,
          currentAcademicYearId: true,
          currentSemester: true,
          currentCourse: { select: { name: true } },
          currentAcademicYear: { select: { name: true } },
        },
      }),
      db.platformSetting.findUnique({
        where: { key: `fee_structures:${session.institutionId}` },
      }).catch(() => null),
    ]);

    const totalFees = invoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
    const verifiedPayments = payments.filter((payment) => payment.status === "SUCCESS" && payment.backendVerified);
    const totalPaid = verifiedPayments.reduce((sum, payment) => sum + payment.amount, 0);
    const totalOutstanding = invoices.reduce((sum, inv) => sum + inv.outstandingAmount, 0);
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

    return NextResponse.json({
      success: true,
      data: {
        institutionName: session.institutionName,
        summary: {
          totalFees,
          totalPaid,
          totalOutstanding,
        },
        feeStructures: feeStructures.map((structure) => ({
          id: structure.id,
          name: structure.name,
          amount: Number(structure.amount),
          academicYear: student?.currentAcademicYear?.name || null,
          course: student?.currentCourse?.name || null,
          semester: structure.semester ?? student?.currentSemester ?? null,
          items: Array.isArray(structure.items) ? structure.items : [],
        })),
        invoices: invoices.map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          title: inv.title,
          totalAmount: inv.totalAmount,
          paidAmount: inv.paidAmount,
          outstandingAmount: inv.outstandingAmount,
          dueDate: inv.dueDate,
          status: inv.status,
          academicYear: inv.enrollment?.academicYear?.name || null,
          course: inv.enrollment?.course?.name || null,
          semester: inv.enrollment?.semester ?? null,
          items: inv.items,
        })),
        payments: payments.map((p) => ({
          id: p.id,
          invoiceNumber: p.invoice.invoiceNumber,
          invoiceTitle: p.invoice.title,
          amount: p.amount,
          paymentMethod: p.paymentMethod,
          transactionRef: p.transactionRef,
          status: p.status,
          backendVerified: p.backendVerified,
          paidAt: p.verifiedAt || p.createdAt,
          receiptNumber: p.receipt?.receiptNumber,
          receiptPdfUrl: p.receipt?.pdfUrl,
        })),
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to fetch fee details" },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
