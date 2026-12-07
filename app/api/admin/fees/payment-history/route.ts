import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  handleAdminApiError,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq } from "@/lib/security/support-access";
import { isValidUuid } from "@/lib/utils/credential-helpers";

function readText(value: unknown, maxLength = 64) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function readInt(value: unknown, def = 20, max = 100) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return def;
  return Math.min(Math.floor(n), max);
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireReadReq(req, institutionId);

    const params = req.nextUrl.searchParams;
    const studentId = readText(params.get("studentId"), 64);
    const page = readInt(params.get("page"), 1);
    const pageSize = readInt(params.get("pageSize"), 20);

    if (!studentId || !isValidUuid(studentId)) {
      return NextResponse.json(
        { success: false, error: "A valid student ID is required." },
        { status: 400 },
      );
    }

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      select: { id: true },
    });
    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 },
      );
    }

    const offset = (page - 1) * pageSize;

    const [payments, totalCount] = await Promise.all([
      db.feePayment.findMany({
        where: {
          institutionId,
          studentId,
        },
        select: {
          id: true,
          amount: true,
          paymentMethod: true,
          transactionRef: true,
          status: true,
          createdAt: true,
          invoice: {
            select: {
              invoiceNumber: true,
              title: true,
            },
          },
          receipt: {
            select: {
              receiptNumber: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: pageSize,
      }),
      db.feePayment.count({
        where: { institutionId, studentId },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        payments: payments.map((p) => ({
          id: p.id,
          amount: Number(p.amount || 0),
          paymentMethod: p.paymentMethod,
          transactionRef: p.transactionRef,
          status: p.status,
          createdAt: p.createdAt,
          invoiceNumber: p.invoice?.invoiceNumber || "",
          invoiceTitle: p.invoice?.title || "",
          receiptNumber: p.receipt?.receiptNumber || null,
        })),
        pagination: {
          page,
          pageSize,
          total: totalCount,
          totalPages: Math.ceil(totalCount / pageSize),
        },
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
