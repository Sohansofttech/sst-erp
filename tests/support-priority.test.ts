import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeSupportPriority, supportPriorityClass, supportPriorityLabel } from "../lib/support-priority";

test("legacy support priorities display as canonical Low, Medium, High and Critical", () => {
  const expected = new Map([
    ["LOW", "Low"], ["NORMAL", "Medium"], ["MEDIUM", "Medium"],
    ["HIGH", "High"], ["URGENT", "Critical"], ["CRITICAL", "Critical"],
  ]);
  for (const [stored, label] of expected) {
    assert.equal(supportPriorityLabel(stored), label);
    assert.equal(normalizeSupportPriority(stored), label.toUpperCase());
    assert.equal(supportPriorityClass(stored), label.toLowerCase());
  }
  assert.equal(supportPriorityLabel("LEGACY_UNKNOWN"), "LEGACY_UNKNOWN");
  assert.equal(normalizeSupportPriority("LEGACY_UNKNOWN"), null);
});

test("Institution Admin and email displays use canonical priority labels without rewriting stored values", async () => {
  const { readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const adminSupport = readFileSync(resolve(process.cwd(), "app/admin/support/page.tsx"), "utf8");
  const ticketService = readFileSync(resolve(process.cwd(), "lib/services/support-ticket.service.ts"), "utf8");
  const notifications = readFileSync(resolve(process.cwd(), "components/super-admin/support-notification-bell.tsx"), "utf8");
  assert.match(adminSupport, /supportPriorityLabel\(priority\)/);
  assert.match(adminSupport, /value="URGENT">Critical/);
  assert.match(adminSupport, /value="NORMAL">Medium/);
  assert.match(ticketService, /supportPriorityLabel\(priority\)/);
  assert.match(notifications, /supportPriorityLabel\(notification\.priority\)/);
});
