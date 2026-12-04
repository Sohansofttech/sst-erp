import test from "node:test";
import assert from "node:assert/strict";
import { computeFeeTotals } from "../lib/fee-totals";

const historicalInvoices = [
  { totalAmount: 65000, paidAmount: 0, outstandingAmount: 65000 },
  { totalAmount: 1000, paidAmount: 400, outstandingAmount: 600 },
  { totalAmount: 2000, paidAmount: 2000, outstandingAmount: 0 },
];

test("historical invoice paid balances display without payments (reproduces + fixes bug)", () => {
  const payments: Array<{ amount: number; status: string; backendVerified: boolean }> = [];
  const totals = computeFeeTotals(historicalInvoices, payments);
  assert.equal(totals.totalFees, 68000, "total fees from invoices");
  assert.equal(totals.totalPaid, 2400, "paid derived from invoice.paidAmount (not 0)");
  assert.equal(totals.totalOutstanding, 65600, "outstanding from invoices");
  assert.equal(totals.transactionCount, 0, "no fabricated transactions");
  assert.equal(totals.totalPaid + totals.totalOutstanding, totals.totalFees, "totals reconcile");

  // Old (buggy) derivation from payment rows would have produced 0:
  const oldTotalPaid = payments
    .filter((p) => p.status === "SUCCESS" && p.backendVerified)
    .reduce((s, p) => s + p.amount, 0);
  assert.equal(oldTotalPaid, 0, "legacy payments-based total was 0 (the bug)");
});

test("live payments still update invoice paid balance and populate history", () => {
  const payments = [{ amount: 400, status: "SUCCESS", backendVerified: true }];
  const totals = computeFeeTotals(historicalInvoices, payments);
  assert.equal(totals.totalPaid, 2400, "invoice.paidAmount remains authoritative");
  assert.equal(totals.transactionCount, 1, "one recorded transaction");
});

test("empty invoice list yields zero totals", () => {
  const totals = computeFeeTotals([], []);
  assert.deepEqual(totals, { totalFees: 0, totalPaid: 0, totalOutstanding: 0, transactionCount: 0 });
});