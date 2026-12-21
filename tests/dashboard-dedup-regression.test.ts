import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const REPO_ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

const dashboardSrc = readSource("components/admin/AdminDashboard.tsx");

// Extract the Quick Actions section (between "4. Quick Actions" and the next section)
const quickActionsStart = dashboardSrc.indexOf('{/* 4. Quick Actions */}');
const quickActionsEnd = dashboardSrc.indexOf("{/* Principal / VP Executive Governance");
const quickActionsSection =
  quickActionsStart >= 0 && quickActionsEnd > quickActionsStart
    ? dashboardSrc.slice(quickActionsStart, quickActionsEnd)
    : dashboardSrc;

function countHrefOccurrences(src: string, href: string): number {
  const regex = new RegExp(`href="${href.replace(/[?]/g, '\\?')}"`, "g");
  const matches = src.match(regex);
  return matches ? matches.length : 0;
}

function countHrefInSection(src: string, href: string): number {
  const regex = new RegExp(`href="${href.replace(/[?]/g, '\\?')}"`, "g");
  const matches = src.match(regex);
  return matches ? matches.length : 0;
}

test("Phase 2: no duplicate destinations within Quick Actions section", () => {
  const hrefs: string[] = [];
  const hrefRegex = /href="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(quickActionsSection)) !== null) {
    hrefs.push(match[1]);
  }
  const unique = new Set(hrefs);
  assert.equal(hrefs.length, unique.size, `duplicate destinations found in Quick Actions: ${hrefs.join(", ")}`);
});

test("Phase 2: exact duplicate Quick Actions removed - /admin/admissions not in Quick Actions", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/admissions"), 0, "/admin/admissions Quick Action duplicate removed");
});

test("Phase 2: exact duplicate Quick Actions removed - /admin/fees not in Quick Actions", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/fees"), 0, "/admin/fees Quick Action duplicate removed");
});

test("Phase 2: exact duplicate Quick Actions removed - /admin/hostel not in Quick Actions", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/hostel"), 0, "/admin/hostel Quick Action duplicate removed");
});

test("Phase 2: exact duplicate Quick Actions removed - /admin/transport not in Quick Actions", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/transport"), 0, "/admin/transport Quick Action duplicate removed");
});

test("Phase 2: exact duplicate Quick Actions removed - /admin/approvals not in Quick Actions", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/approvals"), 0, "/admin/approvals Quick Action duplicate removed");
});

test("Phase 2: distinct Quick Actions preserved - gate-management", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/gate-management"), 1, "Gate Control Quick Action preserved");
});

test("Phase 2: distinct Quick Actions preserved - events", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/events"), 1, "Events Quick Action preserved");
});

test("Phase 2: distinct Quick Actions preserved - audit-logs", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/audit-logs"), 1, "Audit Logs Quick Action preserved");
});

test("Phase 2: distinct Quick Actions preserved - students/import", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/students/import"), 1, "Bulk Import Students Quick Action preserved");
});

test("Phase 2: distinct Quick Actions preserved - students/import?tab=history", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/students/import?tab=history"), 1, "Import History Quick Action preserved");
});

test("Phase 2: distinct Quick Actions preserved - financial-dashboard", () => {
  assert.equal(countHrefInSection(quickActionsSection, "/admin/financial-dashboard"), 1, "Financial Dashboard Quick Action preserved");
});

test("Phase 2: students/import and students/import?tab=history not merged (different purposes)", () => {
  const importCount = countHrefInSection(quickActionsSection, "/admin/students/import");
  const historyCount = countHrefInSection(quickActionsSection, "/admin/students/import?tab=history");
  assert.equal(importCount, 1, "students/import preserved as distinct action");
  assert.equal(historyCount, 1, "students/import?tab=history preserved as distinct action (different purpose)");
});

test("Phase 2: Quick Actions section contains exactly 6 actions", () => {
  const hrefRegex = /href="([^"]+)"/g;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = hrefRegex.exec(quickActionsSection)) !== null) {
    count += 1;
  }
  assert.equal(count, 6, "Quick Actions section contains exactly 6 distinct actions after dedup");
});

test("Phase 2: dashboard cards unchanged - admissions card still present", () => {
  assert.match(dashboardSrc, /href="\/admin\/admissions"/, "Admissions dashboard card preserved (not modified)");
});

test("Phase 2: dashboard cards unchanged - fees card still present", () => {
  assert.match(dashboardSrc, /href="\/admin\/fees"/, "Fees dashboard card preserved (not modified)");
});

test("Phase 2: dashboard cards unchanged - hostel card still present", () => {
  assert.match(dashboardSrc, /href="\/admin\/hostel"/, "Hostel dashboard card preserved (not modified)");
});

test("Phase 2: dashboard cards unchanged - transport card still present", () => {
  assert.match(dashboardSrc, /href="\/admin\/transport"/, "Transport dashboard card preserved (not modified)");
});

test("Phase 2: dashboard cards unchanged - approvals card still present", () => {
  assert.match(dashboardSrc, /href="\/admin\/approvals"/, "Approvals dashboard card preserved (not modified)");
});

test("Phase 2: no unused imports remain - isFeatureEnabled removed", () => {
  assert.match(dashboardSrc, /import \{ getTerminology \} from/, "isFeatureEnabled removed from imports");
  assert.ok(!dashboardSrc.includes("showHostelShortcut"), "showHostelShortcut variable removed");
});
