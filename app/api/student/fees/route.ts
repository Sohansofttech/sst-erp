import { NextRequest, NextResponse } from "next/server";
import { getAuthErrorStatus, requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import {
  buildPaginationMeta,
  PaginationValidationError,
  parsePaginationParams,
} from "@/lib/pagination";
import { computeFeeTotals } from "@/lib/fee-totals";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { page, take, skip } = parsePaginationParams(url.searchParams, {
      defaultTake: 100,
      maxTake: 100,
    });

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    // Fetch bounded invoices/payments alongside SQL aggregates so totals remain exact
    const [invoices, payments, invoiceTotal, invoiceAgg, paymentTotal, verifiedPaymentAgg, student, structureSetting] =
      await Promise.all([
        db.feeInvoice.findMany({
          where: {
            studentId,
            institutionId: session.institutionId,
          },
          // Explicit legacy-safe select (include would request Stage-1 columns).
          select: {
            id: true,
            invoiceNumber: true,
            title: true,
            totalAmount: true,
            paidAmount: true,
            outstandingAmount: true,
            dueDate: true,
            status: true,
            items: {
              select: { id: true, invoiceId: true, description: true, amount: true },
            },
            enrollment: {
              select: {
                academicYear: { select: { name: true } },
                course: { select: { name: true } },
                semester: true,
              },
            },
          },
          orderBy: [{ dueDate: "asc" }, { id: "asc" }],
          skip,
          take,
        }),
        db.feePayment.findMany({
          where: {
            studentId,
            institutionId: session.institutionId,
          },
          // Explicit legacy-safe select.
          select: {
            id: true,
            amount: true,
            paymentMethod: true,
            transactionRef: true,
            status: true,
            backendVerified: true,
            verifiedAt: true,
            createdAt: true,
            receipt: {
              select: { receiptNumber: true, pdfUrl: true },
            },
            invoice: { select: { invoiceNumber: true, title: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
        }),
        db.feeInvoice.count({
          where: { studentId, institutionId: session.institutionId },
        }),
        db.feeInvoice.aggregate({
          where: { studentId, institutionId: session.institutionId },
          _sum: { totalAmount: true, outstandingAmount: true },
        }),
        db.feePayment.count({
          where: { studentId, institutionId: session.institutionId },
        }),
        db.feePayment.aggregate({
          where: {
            studentId,
            institutionId: session.institutionId,
            status: "SUCCESS",
            backendVerified: true,
          },
          _sum: { amount: true },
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

    const totals = computeFeeTotals(invoices, payments);
    const { totalFees, totalPaid, totalOutstanding } = totals;
    const pagination = {
      invoices: buildPaginationMeta(page, take, invoiceTotal),
      payments: buildPaginationMeta(page, take, paymentTotal),
    };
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
        pagination,
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: unknown) {
    if (err instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to fetch fee details" },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
