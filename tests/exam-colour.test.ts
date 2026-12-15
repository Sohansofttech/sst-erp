import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const page = readFileSync(
  new URL("../app/admin/examinations/page.tsx", import.meta.url),
  "utf8"
);
const resultsPage = readFileSync(
  new URL("../app/admin/results/page.tsx", import.meta.url),
  "utf8"
);
const sharedSectionTabs = readFileSync(
  new URL("../components/shared/AdminSectionTabs.tsx", import.meta.url),
  "utf8"
);

const REMOVED_BLUES = ["#EFF6FF", "#BFDBFE", "#6366F1", "#4F46E5", "#0284C7", "#0369A1"];

test("examination UI no longer uses the reported blue shades", () => {
  for (const hex of REMOVED_BLUES) {
    assert.equal(page.includes(hex), false, `${hex} should be replaced`);
  }
});

test("replacement colours reuse existing SST-ERP tokens", () => {
  assert.match(page, /bg-\[#F1F5F9\]/, "neutral slate surface");
  assert.match(page, /border-\[#E2E8F0\]/, "neutral slate border");
  assert.match(page, /border-l-\[#14B8A6\]/, "teal accent");
  assert.match(page, /text-\[#0D9488\]/, "teal text");
  assert.match(page, /border-l-\[#94A3B8\]/, "slate accent");
  assert.match(page, /text-\[#475569\]/, "slate text");
});

test("brand orange and status colours are preserved", () => {
  assert.match(page, /#F5A000/, "brand orange retained");
  assert.match(page, /#16A34A/, "success green retained");
  assert.match(page, /#DC2626/, "danger red retained");
});

test("Examinations and Results use the shared navy section navigation", () => {
  assert.match(page, /<AdminSectionTabs/);
  assert.match(resultsPage, /<AdminSectionTabs/);
  assert.match(sharedSectionTabs, /flex-nowrap/);
  assert.match(sharedSectionTabs, /overflow-x-auto/);
  assert.match(sharedSectionTabs, /bg-\[#123B5A\] text-white shadow-xs/);
  assert.match(sharedSectionTabs, /text-\[#475569\] hover:bg-white\/80 hover:text-\[#1E293B\]/);
  assert.match(sharedSectionTabs, /focus-visible:ring-\[#123B5A\]/);
});

test("examination summary cards open their corresponding filtered views", () => {
  for (const label of ["Total Exams", "Upcoming", "Ongoing", "Completed", "Papers Scheduled", "Exam Halls"]) {
    assert.match(page, new RegExp(`label: "${label}"`), `${label} summary card exists`);
  }
  assert.match(page, /openCycleView\("all"\)/);
  assert.match(page, /openCycleView\("Scheduled", true\)/);
  assert.match(page, /openCycleView\("Ongoing"\)/);
  assert.match(page, /openCycleView\("Completed"\)/);
  assert.match(page, /onClick: openScheduledPapers/);
  assert.match(page, /onClick: \(\) => setActiveTab\("halls"\)/);
  assert.match(page, /selectedUpcomingOnly && \(exam\.status !== "Scheduled" \|\| exam\.startDate < todayDateKey\)/);
  assert.match(page, /setSelectedStatus\(status\)/);
});

test("duplicate dashboard workflow is removed and real exam API fields feed the cards", () => {
  assert.doesNotMatch(page, /Examination Operational Workflow|View All Cycles|Manage Timetable|Check Eligibility/);
  assert.match(page, /normalizeExamStatus\(e\.status\)/);
  assert.match(page, /Array\.isArray\(e\.examSubjectSlots\) \? e\.examSubjectSlots : e\.slots/);
  assert.match(page, /slot\.status === "Scheduled"/);
  assert.match(page, /setScheduledPapersOnly\(true\)/);
  assert.match(page, /visibleExamSlots\.map\(\(slot\) =>/);
});
