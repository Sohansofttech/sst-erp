import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  LatestRequestTracker,
  loadMaintenanceTicketCollections,
  readApiCollection,
} from "../lib/hostel/api-collections";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 500, json: async () => body } as Response;
}

test("empty API collection is a valid empty result", () => {
  assert.deepEqual(readApiCollection({ success: true, data: [] }, ["data"], "Maintenance tickets"), []);
});

test("missing and null collections remain explicit response errors", () => {
  assert.throws(() => readApiCollection({ success: true }, ["data"], "Maintenance tickets"), /did not include a valid data collection/);
  assert.throws(() => readApiCollection({ success: true, data: null }, ["data"], "Maintenance tickets"), /did not include a valid data collection/);
});

test("optional record fields can be absent without changing the collection contract", async () => {
  const result = await loadMaintenanceTicketCollections<{ id: string; reportedBy?: null }>(
    async () => jsonResponse({ success: true, data: [{ id: "ticket-1", reportedBy: null }] }),
    { status: "OPEN", category: "all", priority: "all", blockId: "all" },
  );
  assert.deepEqual(result, [{ id: "ticket-1", reportedBy: null }]);
});

test("pending maintenance requests include OPEN, ASSIGNED, and IN_PROGRESS", async () => {
  const requestedStatuses: string[] = [];
  const rows = await loadMaintenanceTicketCollections<{ status: string }>(async (input) => {
    const url = new URL(String(input), "http://localhost");
    const status = url.searchParams.get("status") || "";
    requestedStatuses.push(status);
    return jsonResponse({ success: true, data: [{ status }] });
  }, { status: "PENDING", category: "all", priority: "all", blockId: "all" });
  assert.deepEqual(requestedStatuses.sort(), ["ASSIGNED", "IN_PROGRESS", "OPEN"]);
  assert.deepEqual(rows.map((row) => row.status).sort(), ["ASSIGNED", "IN_PROGRESS", "OPEN"]);
});

test("HTTP failures preserve the API error instead of appearing as empty data", async () => {
  await assert.rejects(
    loadMaintenanceTicketCollections(async () => jsonResponse({ success: false, error: "Hostel service unavailable" }, false), {
      status: "OPEN", category: "all", priority: "all", blockId: "all",
    }),
    /Hostel service unavailable/,
  );
});

test("a pending request remains pending until its response arrives", async () => {
  let resolveResponse!: (response: Response) => void;
  const pending = loadMaintenanceTicketCollections(async () => new Promise<Response>((resolve) => { resolveResponse = resolve; }), {
    status: "OPEN", category: "all", priority: "all", blockId: "all",
  });
  let settled = false;
  void pending.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  resolveResponse(jsonResponse({ success: true, data: [] }));
  assert.deepEqual(await pending, []);
});

test("new navigation requests invalidate older pending responses", () => {
  const tracker = new LatestRequestTracker();
  const tabRequest = tracker.begin();
  const maintenanceRefresh = tracker.begin();
  assert.equal(tracker.isCurrent(tabRequest), false);
  assert.equal(tracker.isCurrent(maintenanceRefresh), true);
  tracker.invalidate(maintenanceRefresh);
  assert.equal(tracker.isCurrent(maintenanceRefresh), false);
});

test("repeated maintenance loads continue returning validated arrays", async () => {
  let call = 0;
  for (let refresh = 0; refresh < 5; refresh += 1) {
    const items = await loadMaintenanceTicketCollections<{ id: number }>(async () => {
      call += 1;
      return jsonResponse({ success: true, data: [{ id: call }] });
    }, { status: "OPEN", category: "all", priority: "all", blockId: "all" });
    assert.equal(items.length, 1);
    assert.equal(typeof items[0].id, "number");
  }
});

test("notification mark-as-read button and global icon-only rule enforce centered flex alignment", () => {
  const root = process.cwd();
  const dropdownSrc = fs.readFileSync(path.join(root, "components/shared/NotificationDropdown.tsx"), "utf8");
  const globalsSrc = fs.readFileSync(path.join(root, "app/globals.css"), "utf8");

  assert.match(dropdownSrc, /aria-label="Mark notification as read"/);
  assert.match(dropdownSrc, /data-button-style="preserve"/);
  assert.match(dropdownSrc, /inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full/);
  assert.match(globalsSrc, /\[data-icon-only="true"\][^}]*display:\s*inline-flex;/);
});

test("hostel overview removes View queue while keeping Maintenance tab and non-reloading tab state", () => {
  const root = process.cwd();
  const hostelSrc = fs.readFileSync(path.join(root, "app/admin/hostel/InstitutionHostelManagementContent.tsx"), "utf8");
  const hostelPageSrc = fs.readFileSync(path.join(root, "app/admin/hostel/page.tsx"), "utf8");

  assert.equal(/View queue/i.test(hostelSrc), false);
  assert.match(hostelSrc, /Pending maintenance requests/i);
  assert.match(hostelSrc, /id:\s*"maintenance"/);
  assert.equal(hostelSrc.includes("router.replace("), false);
  assert.match(hostelSrc, /window\.history\.replaceState/);
  assert.match(hostelPageSrc, /export const instant = false;/);
});

test("hostel sub-pages avoid infinite render-fetch loops and preserve initial SSR slices", () => {
  const root = process.cwd();
  const attendanceSrc = fs.readFileSync(path.join(root, "app/admin/hostel/attendance/AttendanceContent.tsx"), "utf8");
  const inoutSrc = fs.readFileSync(path.join(root, "app/admin/hostel/inout/InOutContent.tsx"), "utf8");
  const leaveSrc = fs.readFileSync(path.join(root, "app/admin/hostel/leave/LeaveContent.tsx"), "utf8");
  const maintenanceSrc = fs.readFileSync(path.join(root, "app/admin/hostel/maintenance/MaintenanceContent.tsx"), "utf8");

  assert.match(attendanceSrc, /const loadAttendance = useCallback\(/);
  assert.match(attendanceSrc, /hasMountedRef/);
  assert.equal(inoutSrc.includes("/api/admin/security/campus-inout"), false);
  assert.match(inoutSrc, /const loadLogs = useCallback\(/);
  assert.match(leaveSrc, /hasMountedRef/);
  assert.match(maintenanceSrc, /hasMountedRef/);
});
