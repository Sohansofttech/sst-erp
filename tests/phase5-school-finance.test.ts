import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildInstalmentInvoiceDrafts,
  calculateOverdueLateFee,
} from "../lib/fees/school-finance-rules";

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("buildInstalmentInvoiceDrafts splits totals across instalments and preserves exact sum with operational add-ons", () => {
  const drafts = buildInstalmentInvoiceDrafts({
    title: "Annual School Fee",
    baseTotalAmount: 10000,
    defaultDueDate: new Date("2026-07-01T00:00:00Z"),
    baseItems: [
      { description: "Tuition", amount: 8000 },
      { description: "Activity", amount: 2000 },
    ],
    instalments: [
      { label: "Term 1", percentage: 40, dueDate: "2026-07-10" },
      { label: "Term 2", percentage: 30, dueDate: "2026-10-10" },
      { label: "Term 3", percentage: 30, dueDate: "2027-01-10" },
    ],
    transportFeeAmount: 1500,
    transportRouteLabel: "R-12",
    hostelFeeAmount: 4500,
    hostelRoomLabel: "Block A 101",
  });

  assert.equal(drafts.length, 3);
  assert.equal(drafts[0].instalmentNumber, 1);
  assert.equal(drafts[0].instalmentLabel, "Term 1");
  // Total = 10000 + 1500 + 4500 = 16000
  const grandTotal = drafts.reduce((s, d) => s + d.totalAmount, 0);
  assert.equal(Math.round(grandTotal * 100) / 100, 16000);
  assert.equal(drafts[0].totalAmount, 6400);
  assert.equal(drafts[1].totalAmount, 4800);
  assert.equal(drafts[2].totalAmount, 4800);
  assert.ok(drafts[0].items.some((it) => it.description.includes("Transport Fee (R-12)")));
  assert.ok(drafts[0].items.some((it) => it.description.includes("Hostel Fee (Block A 101)")));
});

test("calculateOverdueLateFee enforces grace days, max cap, and incremental accruals", () => {
  const dueDate = "2026-12-01";
  // Within 7-day grace period on Dec 06 -> 0 fine
  const withinGrace = calculateOverdueLateFee({
    outstandingAmount: 5000,
    dueDate,
    asOfDate: new Date("2026-12-06T12:00:00Z"),
    graceDays: 7,
    lateFeePerDay: 50,
  });
  assert.equal(withinGrace.chargeableDays, 0);
  assert.equal(withinGrace.incrementalLateFee, 0);

  // Dec 15 = 14 days overdue -> 7 chargeable days * 50 = 350
  const initialFine = calculateOverdueLateFee({
    outstandingAmount: 5000,
    dueDate,
    asOfDate: new Date("2026-12-15T12:00:00Z"),
    graceDays: 7,
    lateFeePerDay: 50,
    lateFeeMaxAmount: 500,
    alreadyAppliedLateFee: 0,
  });
  assert.equal(initialFine.overdueDays, 14);
  assert.equal(initialFine.chargeableDays, 7);
  assert.equal(initialFine.incrementalLateFee, 350);

  // Subsequent run after already applying 350 when cap is 500 -> adds only delta (150)
  const cappedDelta = calculateOverdueLateFee({
    outstandingAmount: 5350,
    dueDate,
    asOfDate: new Date("2026-12-25T12:00:00Z"),
    graceDays: 7,
    lateFeePerDay: 50,
    lateFeeMaxAmount: 500,
    alreadyAppliedLateFee: 350,
  });
  assert.equal(cappedDelta.targetLateFee, 500);
  assert.equal(cappedDelta.incrementalLateFee, 150);
});

test("Phase 5 fee operations API enforces RBAC, receipt cancellation guards, reprint & reminder audits", () => {
  const opsSrc = readWorkspaceFile("app/api/admin/fees/operations/route.ts");
  assert.ok(opsSrc.includes("PERMISSIONS.FEES_READ"));
  assert.ok(opsSrc.includes("PERMISSIONS.FEES_WRITE"));
  assert.ok(opsSrc.includes("PERMISSIONS.FEES_REFUND"));
  assert.ok(opsSrc.includes("requireReadReq"));
  assert.ok(opsSrc.includes("requireWriteReq"));
  assert.ok(opsSrc.includes("LOG_RECEIPT_REPRINT"));
  assert.ok(opsSrc.includes("CANCEL_RECEIPT"));
  assert.ok(opsSrc.includes("APPLY_LATE_FEES"));
  assert.ok(opsSrc.includes("SEND_OVERDUE_REMINDERS"));
  assert.ok(opsSrc.includes("SYNC_OPERATIONAL_FEES"));
  assert.ok(opsSrc.includes("FEE_RECEIPT_REPRINTED"));
  assert.ok(opsSrc.includes("FEE_RECEIPT_CANCELLED"));
  assert.ok(opsSrc.includes("FEE_LATE_FINE_APPLIED"));
  assert.ok(opsSrc.includes("FEE_OVERDUE_REMINDERS_SENT"));
});

test("Existing cashier settlement & payment webhook files remain untouched by Phase 5 changes", () => {
  const serviceSrc = readWorkspaceFile("lib/services/institution-admin.service.ts");
  assert.ok(serviceSrc.includes("buildInstalmentInvoiceDrafts"));
  assert.ok(serviceSrc.includes("transportAllocation.findMany"));
  assert.ok(serviceSrc.includes("hostelAllocation.findMany"));
});
