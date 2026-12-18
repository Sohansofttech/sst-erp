import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { ForbiddenError } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/services/institution-admin.service";
import { calculateOverdueLateFee, roundMoney } from "@/lib/fees/school-finance-rules";
import { acquireInstitutionAdvisoryLock } from "@/lib/db/concurrency";
import { sendNotification } from "@/lib/services/notification.service";
import { sendEmail } from "@/lib/services/email.service";

function maskContact(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.includes("@")) {
    const [u, d] = value.split("@");
    return `${u.slice(0, 2)}***@${d}`;
  }
  return value.length > 4 ? `***${value.slice(-4)}` : value;
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireSchoolInstitution(institutionId, "School Fee Operations");
    await requireReadReq(req, institutionId);

    const now = new Date();
    const [
      policy,
      overdueInvoices,
      transportCount,
      hostelCount,
      receipts,
      recentAudits,
    ] = await Promise.all([
      db.schoolPolicy.findFirst({
        where: { institutionId },
        orderBy: { createdAt: "asc" },
        select: { feeGraceDays: true, lateFeePerDay: true, notifyOnFeeDue: true },
      }),
      db.feeInvoice.findMany({
        where: {
          institutionId,
          outstandingAmount: { gt: 0 },
          dueDate: { lt: now },
        },
        select: {
          id: true,
          invoiceNumber: true,
          title: true,
          totalAmount: true,
          paidAmount: true,
          outstandingAmount: true,
          dueDate: true,
          status: true,
          lateFeeApplied: true,
          student: {
            select: {
              id: true,
              fullName: true,
              admissionNumber: true,
              rollNumber: true,
            },
          },
        },
        orderBy: { dueDate: "asc" },
        take: 100,
      }),
      db.transportAllocation.count({ where: { institutionId } }),
      db.hostelAllocation.count({ where: { institutionId, status: "ACTIVE" } }),
      db.feeReceipt.findMany({
        where: { institutionId },
        select: {
          id: true,
          receiptNumber: true,
          status: true,
          reprintCount: true,
          lastReprintedAt: true,
          cancelledAt: true,
          cancellationReason: true,
          amountPaid: true,
          issuedDate: true,
        },
        orderBy: { issuedDate: "desc" },
        take: 100,
      }),
      db.auditLog.findMany({
        where: {
          institutionId,
          action: {
            in: [
              "FEE_LATE_FINE_APPLIED",
              "FEE_RECEIPT_CANCELLED",
              "FEE_RECEIPT_REPRINTED",
              "FEE_OVERDUE_REMINDERS_SENT",
              "FEE_OPERATIONAL_SYNC",
            ],
          },
        },
        include: { user: { select: { name: true, email: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        policy: {
          feeGraceDays: policy?.feeGraceDays ?? 7,
          lateFeePerDay: Number(policy?.lateFeePerDay ?? 0),
          notifyOnFeeDue: policy?.notifyOnFeeDue ?? true,
        },
        overdueInvoices,
        allocations: {
          transportActiveCount: transportCount,
          hostelActiveCount: hostelCount,
        },
        receiptControls: receipts,
        recentAudits,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || "").toUpperCase();

    if (action === "LOG_RECEIPT_REPRINT") {
      const { institutionId, userId } = await resolveAdminContext(req, {
        requiredPermission: PERMISSIONS.FEES_READ,
      });
      await requireSchoolInstitution(institutionId, "School Fee Operations");
      await requireWriteReq(req, institutionId);
      const receiptNumber =
        typeof body.receiptNumber === "string" ? body.receiptNumber.trim() : "";
      if (!receiptNumber) {
        return NextResponse.json(
          { success: false, error: "Receipt number is required." },
          { status: 400 }
        );
      }

      const receipt = await db.feeReceipt.findFirst({
        where: { institutionId, receiptNumber },
        select: { id: true, status: true, reprintCount: true, feePaymentId: true },
      });
      if (!receipt) {
        return NextResponse.json(
          { success: false, error: "Receipt not found in this institution." },
          { status: 404 }
        );
      }
      if (receipt.status === "CANCELLED") {
        return NextResponse.json(
          { success: false, error: "Cancelled receipts cannot be reprinted." },
          { status: 409 }
        );
      }

      const updated = await db.feeReceipt.update({
        where: { id: receipt.id },
        data: {
          reprintCount: { increment: 1 },
          lastReprintedAt: new Date(),
          lastReprintedByUserId: userId,
        },
        select: { id: true, receiptNumber: true, reprintCount: true, lastReprintedAt: true },
      });

      await recordAuditLog(db, {
        institutionId,
        userId,
        action: "FEE_RECEIPT_REPRINTED",
        entityType: "FEE_RECEIPT",
        entityId: updated.id,
        newValuesJson: JSON.stringify({
          receiptNumber: updated.receiptNumber,
          reprintCount: updated.reprintCount,
          reason: typeof body.reason === "string" ? body.reason.trim() : "Duplicate copy requested",
        }),
      });

      return NextResponse.json({
        success: true,
        message: `Receipt ${updated.receiptNumber} reprint logged (#${updated.reprintCount}).`,
        data: updated,
      });
    }

    const { institutionId, userId, permissions, userRole } = await requireActiveSubscription(
      req,
      { requiredPermission: PERMISSIONS.FEES_WRITE }
    );
    await requireSchoolInstitution(institutionId, "School Fee Operations");
    await requireWriteReq(req, institutionId);

    // 1. Permission-Controlled Receipt Cancellation
    if (action === "CANCEL_RECEIPT") {
      if (!hasPermission(permissions, PERMISSIONS.FEES_REFUND, userRole)) {
        throw new ForbiddenError(
          "Forbidden: Receipt cancellation requires fees:refund permission."
        );
      }
      const receiptId = typeof body.receiptId === "string" ? body.receiptId.trim() : "";
      const receiptNumber =
        typeof body.receiptNumber === "string" ? body.receiptNumber.trim() : "";
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if ((!receiptId && !receiptNumber) || reason.length < 3) {
        return NextResponse.json(
          { success: false, error: "Receipt identifier and cancellation reason are required." },
          { status: 400 }
        );
      }

      const cancelled = await db.$transaction(async (tx) => {
        const receipt = await tx.feeReceipt.findFirst({
          where: {
            institutionId,
            ...(receiptId ? { id: receiptId } : { receiptNumber }),
          },
          select: {
            id: true,
            receiptNumber: true,
            status: true,
            amountPaid: true,
            feePaymentId: true,
            feePayment: {
              select: {
                id: true,
                invoiceId: true,
                amount: true,
                invoice: {
                  select: {
                    id: true,
                    totalAmount: true,
                    paidAmount: true,
                    outstandingAmount: true,
                    dueDate: true,
                  },
                },
              },
            },
          },
        });
        if (!receipt) {
          const err: any = new Error("Receipt not found in this institution.");
          err.statusCode = 404;
          throw err;
        }
        if (receipt.status === "CANCELLED") {
          const err: any = new Error("Receipt is already cancelled.");
          err.statusCode = 409;
          throw err;
        }

        const now = new Date();
        if (receipt.feePayment?.invoice?.id && typeof tx.$queryRaw === "function") {
          await tx.$queryRaw`
            SELECT id FROM fee_invoices
            WHERE id = ${receipt.feePayment.invoice.id} AND "institutionId" = ${institutionId}
            FOR UPDATE
          `;
        }
        const updReceipt = await tx.feeReceipt.update({
          where: { id: receipt.id },
          data: {
            status: "CANCELLED",
            cancelledAt: now,
            cancelledByUserId: userId,
            cancellationReason: reason,
          },
          select: {
            id: true,
            receiptNumber: true,
            status: true,
            cancelledAt: true,
            cancellationReason: true,
          },
        });

        await tx.feePayment.update({
          where: { id: receipt.feePaymentId },
          data: {
            status: "FAILED",
            voidedAt: now,
            voidedByUserId: userId,
            voidReason: reason,
          },
        });

        const inv = receipt.feePayment?.invoice;
        if (inv) {
          const nextPaid = Math.max(0, roundMoney(inv.paidAmount - receipt.feePayment.amount));
          const nextOutstanding = Math.max(0, roundMoney(inv.totalAmount - nextPaid));
          const nextStatus =
            nextOutstanding <= 0.01
              ? "PAID"
              : nextPaid > 0
                ? "PARTIAL"
                : new Date(inv.dueDate) < now
                  ? "OVERDUE"
                  : "UNPAID";

          await tx.feeInvoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              outstandingAmount: nextOutstanding,
              status: nextStatus,
            },
          });
        }

        await recordAuditLog(tx, {
          institutionId,
          userId: userId || "admin",
          action: "FEE_RECEIPT_CANCELLED",
          entityType: "FEE_RECEIPT",
          entityId: updReceipt.id,
          newValuesJson: JSON.stringify({
            receiptNumber: updReceipt.receiptNumber,
            amountReversed: receipt.amountPaid,
            reason,
          }),
        });

        return updReceipt;
      });

      return NextResponse.json({
        success: true,
        message: `Receipt ${cancelled.receiptNumber} cancelled and invoice balance restored.`,
        data: cancelled,
      });
    }

    // 2. Apply Overdue Late Fines using SchoolPolicy / Overrides
    if (action === "APPLY_LATE_FEES") {
      const policy = await db.schoolPolicy.findFirst({
        where: { institutionId },
        orderBy: { createdAt: "asc" },
        select: { feeGraceDays: true, lateFeePerDay: true },
      });

      const graceDays =
        body.graceDays !== undefined ? Number(body.graceDays) : (policy?.feeGraceDays ?? 7);
      const lateFeePerDay =
        body.lateFeePerDay !== undefined
          ? Number(body.lateFeePerDay)
          : Number(policy?.lateFeePerDay ?? 0);
      const lateFeeMaxAmount =
        body.lateFeeMaxAmount !== undefined && body.lateFeeMaxAmount !== ""
          ? Number(body.lateFeeMaxAmount)
          : undefined;

      if (!Number.isFinite(lateFeePerDay) || lateFeePerDay <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Configure a positive late fee per day (either here or in School Settings -> Policies).",
          },
          { status: 400 }
        );
      }

      const now = new Date();
      const targetInvoices = await db.feeInvoice.findMany({
        where: {
          institutionId,
          ...(body.invoiceId ? { id: String(body.invoiceId) } : {}),
          status: { notIn: ["CANCELLED", "VOID", "PAID"] },
          outstandingAmount: { gt: 0 },
          dueDate: { lt: now },
        },
        select: {
          id: true,
          invoiceNumber: true,
          totalAmount: true,
          outstandingAmount: true,
          dueDate: true,
          lateFeeApplied: true,
        },
        take: 300,
      });

      let updatedCount = 0;
      let totalFineAdded = 0;

      await db.$transaction(async (tx) => {
        for (const inv of targetInvoices) {
          const calc = calculateOverdueLateFee({
            outstandingAmount: inv.outstandingAmount,
            dueDate: inv.dueDate,
            asOfDate: now,
            graceDays,
            lateFeePerDay,
            lateFeeMaxAmount,
            alreadyAppliedLateFee: inv.lateFeeApplied,
          });
          if (calc.incrementalLateFee <= 0) continue;

          await tx.feeInvoice.update({
            where: { id: inv.id },
            data: {
              totalAmount: roundMoney(inv.totalAmount + calc.incrementalLateFee),
              outstandingAmount: roundMoney(inv.outstandingAmount + calc.incrementalLateFee),
              lateFeeApplied: roundMoney((inv.lateFeeApplied || 0) + calc.incrementalLateFee),
              lateFeeCalculatedAt: now,
              status: "OVERDUE",
              items: {
                create: {
                  description: `Late Fee Assessment (${calc.chargeableDays} days overdue)`,
                  amount: calc.incrementalLateFee,
                },
              },
            },
          });
          updatedCount += 1;
          totalFineAdded = roundMoney(totalFineAdded + calc.incrementalLateFee);
        }

        if (updatedCount > 0) {
          await recordAuditLog(tx, {
            institutionId,
            userId: userId || "admin",
            action: "FEE_LATE_FINE_APPLIED",
            entityType: "FEE_INVOICE",
            entityId: body.invoiceId ? String(body.invoiceId) : "bulk",
            newValuesJson: JSON.stringify({
              updatedCount,
              totalFineAdded,
              graceDays,
              lateFeePerDay,
            }),
          });
        }
      });

      return NextResponse.json({
        success: true,
        message:
          updatedCount > 0
            ? `Applied ₹${totalFineAdded.toLocaleString("en-IN")} late fees across ${updatedCount} overdue invoice(s).`
            : "No overdue invoices required additional late fees today.",
        data: { updatedCount, totalFineAdded },
      });
    }

    // 3. Automated / Manual Overdue Defaulter Reminders to Parents & Students
    if (action === "SEND_OVERDUE_REMINDERS") {
      const now = new Date();
      const overdue = await db.feeInvoice.findMany({
        where: {
          institutionId,
          ...(body.invoiceId ? { id: String(body.invoiceId) } : {}),
          outstandingAmount: { gt: 0 },
          dueDate: { lt: now },
        },
        include: {
          institution: { select: { name: true } },
          student: {
            select: {
              id: true,
              fullName: true,
              firstName: true,
              lastName: true,
              email: true,
              userId: true,
              guardianLinks: {
                where: { isVerified: true, canAccessPortal: true },
                include: {
                  guardianAccount: {
                    include: { user: { select: { id: true, email: true } } },
                  },
                },
              },
            },
          },
        },
        take: 100,
      });

      let notifiedCount = 0;
      let emailedCount = 0;
      const sendEmails = body.sendEmail !== false;

      for (const inv of overdue) {
        const studentName =
          inv.student?.fullName ||
          `${inv.student?.firstName || ""} ${inv.student?.lastName || ""}`.trim() ||
          "Student";
        const msg = `Fee Reminder: Invoice ${inv.invoiceNumber} (${inv.title}) has an overdue balance of ₹${inv.outstandingAmount.toLocaleString("en-IN")} (Due ${new Date(inv.dueDate).toLocaleDateString("en-IN")}). Kindly settle promptly.`;

        const recipientIds = Array.from(
          new Set(
            [
              inv.student?.userId,
              ...(inv.student?.guardianLinks || []).map((g) => g.guardianAccount?.user?.id),
            ].filter((id): id is string => Boolean(id))
          )
        );

        if (recipientIds.length > 0) {
          await sendNotification({
            institutionId,
            title: `Overdue Fee Reminder — ${inv.invoiceNumber}`,
            message: msg,
            category: "FEE",
            audienceRole: "PARENT",
            recipientUserIds: recipientIds,
            mandatory: true,
          });
          notifiedCount += 1;
        }

        if (sendEmails) {
          const emailAddrs = Array.from(
            new Set(
              [
                inv.student?.email,
                ...(inv.student?.guardianLinks || []).map((g) => g.guardianAccount?.user?.email),
              ].filter((e): e is string => Boolean(e))
            )
          );
          for (const emailAddr of emailAddrs) {
            try {
              const emailRes = await sendEmail({
                to: emailAddr,
                subject: `[${inv.institution?.name || "School ERP"}] Overdue Fee Reminder — ${inv.invoiceNumber}`,
                html: `<p>Dear Parent / Guardian,</p><p>${msg}</p><p>Student: <strong>${studentName}</strong></p>`,
                institutionId,
              });
              await db.notificationDeliveryLog.create({
                data: {
                  institutionId,
                  studentId: inv.studentId,
                  channel: "EMAIL",
                  purpose: "DEFAULTER_REMINDER",
                  recipientMasked: maskContact(emailAddr),
                  providerName: emailRes.provider || "SYSTEM",
                  status: emailRes.success ? "SENT" : "FAILED",
                  errorMessage: emailRes.error || null,
                  triggeredByUserId: userId,
                },
              });
              if (emailRes.success) emailedCount += 1;
            } catch {}
          }
        }

        await db.notificationDeliveryLog.create({
          data: {
            institutionId,
            studentId: inv.studentId,
            channel: "IN_APP",
            purpose: "DEFAULTER_REMINDER",
            recipientMasked: `${recipientIds.length} portal user(s)`,
            providerName: "PORTAL_INBOX",
            status: recipientIds.length > 0 ? "SENT" : "DISABLED",
            triggeredByUserId: userId,
          },
        });
      }

      await recordAuditLog(db, {
        institutionId,
        userId: userId || "admin",
        action: "FEE_OVERDUE_REMINDERS_SENT",
        entityType: "FEE_INVOICE",
        entityId: body.invoiceId ? String(body.invoiceId) : "bulk",
        newValuesJson: JSON.stringify({
          invoicesScanned: overdue.length,
          notifiedCount,
          emailedCount,
        }),
      });

      return NextResponse.json({
        success: true,
        message: `Overdue reminders sent for ${notifiedCount} invoice(s) (${emailedCount} email(s)).`,
        data: { scanned: overdue.length, notifiedCount, emailedCount },
      });
    }

    // 4. Optional Sync of TransportAllocation & HostelAllocation to FeeInvoice
    if (action === "SYNC_OPERATIONAL_FEES") {
      const cycleLabel =
        typeof body.cycleLabel === "string" && body.cycleLabel.trim()
          ? body.cycleLabel.trim()
          : `Transport & Hostel Fee (${new Date().toLocaleString("en-US", { month: "short", year: "numeric" })})`;
      const transportAmount = Math.max(0, Number(body.transportAmount || 0));
      const hostelAmount = Math.max(0, Number(body.hostelAmount || 0));
      const dueDate = body.dueDate
        ? new Date(body.dueDate)
        : new Date(Date.now() + 15 * 86400000);

      if (transportAmount <= 0 && hostelAmount <= 0) {
        return NextResponse.json(
          { success: false, error: "Provide a positive transport fee or hostel fee amount to bill." },
          { status: 400 }
        );
      }

      const [transportAllocs, hostelAllocs, existingInvoices] = await Promise.all([
        transportAmount > 0
          ? db.transportAllocation.findMany({
              where: { institutionId, student: { status: "ACTIVE" } },
              select: { studentId: true, routeNumber: true, routeName: true },
            })
          : Promise.resolve([]),
        hostelAmount > 0
          ? db.hostelAllocation.findMany({
              where: { institutionId, status: "ACTIVE", student: { status: "ACTIVE" } },
              select: {
                studentId: true,
                room: { select: { roomNumber: true, block: { select: { name: true } } } },
              },
            })
          : Promise.resolve([]),
        db.feeInvoice.findMany({
          where: { institutionId, title: cycleLabel },
          select: { studentId: true },
        }),
      ]);

      const alreadyBilled = new Set(existingInvoices.map((i) => i.studentId));
      const byStudent = new Map<string, Array<{ description: string; amount: number }>>();

      for (const t of transportAllocs) {
        if (alreadyBilled.has(t.studentId)) continue;
        const items = byStudent.get(t.studentId) || [];
        items.push({
          description: `Transport Fee (${t.routeNumber} — ${t.routeName})`,
          amount: transportAmount,
        });
        byStudent.set(t.studentId, items);
      }

      for (const h of hostelAllocs) {
        if (alreadyBilled.has(h.studentId)) continue;
        const items = byStudent.get(h.studentId) || [];
        const roomLabel = [h.room?.block?.name, h.room?.roomNumber].filter(Boolean).join(" ");
        items.push({
          description: roomLabel ? `Hostel Fee (${roomLabel})` : "Hostel Accommodation Fee",
          amount: hostelAmount,
        });
        byStudent.set(h.studentId, items);
      }

      if (byStudent.size === 0) {
        return NextResponse.json({
          success: true,
          message: `All active allocated students are already billed for "${cycleLabel}".`,
          data: { createdCount: 0 },
        });
      }

      const year = new Date().getFullYear();
      const created = await db.$transaction(async (tx) => {
        await acquireInstitutionAdvisoryLock(tx, institutionId, "fee_invoice_number");
        const count = await tx.feeInvoice.count({ where: { institutionId } });
        let idx = 1;
        const list = [];
        for (const [stuId, items] of byStudent.entries()) {
          const total = roundMoney(items.reduce((s, it) => s + it.amount, 0));
          const invoiceNumber = `INV-${year}-${String(count + idx).padStart(5, "0")}`;
          idx += 1;
          const inv = await tx.feeInvoice.create({
            data: {
              institutionId,
              studentId: stuId,
              invoiceNumber,
              title: cycleLabel,
              totalAmount: total,
              paidAmount: 0,
              outstandingAmount: total,
              dueDate,
              status: "UNPAID",
              items: { create: items },
            },
            select: { id: true, invoiceNumber: true, studentId: true, totalAmount: true },
          });
          list.push(inv);
        }
        await recordAuditLog(tx, {
          institutionId,
          userId: userId || "admin",
          action: "FEE_OPERATIONAL_SYNC",
          entityType: "FEE_INVOICE",
          entityId: "operational-sync",
          newValuesJson: JSON.stringify({
            cycleLabel,
            createdCount: list.length,
            transportAmount,
            hostelAmount,
          }),
        });
        return list;
      });

      return NextResponse.json({
        success: true,
        message: `Generated ${created.length} Transport/Hostel invoice(s) for "${cycleLabel}".`,
        data: { createdCount: created.length, invoices: created },
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported finance operation." }, { status: 400 });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
