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

test("hostel CRUD, leave review, attendance end-of-day, maintenance assignees, and Warden routes avoid 404/403 bugs", () => {
  const root = process.cwd();
  const leaveSrc = fs.readFileSync(path.join(root, "app/admin/hostel/leave/LeaveContent.tsx"), "utf8");
  const buildingsSrc = fs.readFileSync(path.join(root, "app/admin/hostel/blocks/BuildingsContent.tsx"), "utf8");
  const maintenanceSrc = fs.readFileSync(path.join(root, "app/admin/hostel/maintenance/MaintenanceContent.tsx"), "utf8");
  const wardenDashboardSrc = fs.readFileSync(path.join(root, "app/admin/hostel/HostelDashboardContent.tsx"), "utf8");
  const attendanceApiSrc = fs.readFileSync(path.join(root, "app/api/admin/hostel/attendance/route.ts"), "utf8");
  const leaveApiSrc = fs.readFileSync(path.join(root, "app/api/admin/hostel/leave-requests/route.ts"), "utf8");

  assert.equal(leaveSrc.includes("/review`"), false);
  assert.match(leaveSrc, /fetch\("\/api\/admin\/hostel\/leave-requests",\s*\{\s*method:\s*"PUT"/);

  assert.equal(buildingsSrc.includes('"/admin/hostel/rooms'), false);
  assert.equal(buildingsSrc.includes('`/admin/hostel/rooms'), false);
  assert.equal(buildingsSrc.includes("data.block"), false);
  assert.match(buildingsSrc, /readApiRecord/);

  assert.equal(maintenanceSrc.includes('"/api/admin/hostel/wardens"'), false);
  assert.match(maintenanceSrc, /\/api\/admin\/hostel\/maintenance\?resource=assignees/);

  assert.equal(wardenDashboardSrc.includes("This module is being implemented"), false);
  assert.match(wardenDashboardSrc, /href="\/admin\/hostel\/attendance"/);
  assert.match(wardenDashboardSrc, /href="\/admin\/hostel\/leave"/);
  assert.match(wardenDashboardSrc, /href="\/admin\/hostel\/maintenance"/);

  assert.match(attendanceApiSrc, /hostelAttendanceTables/);
  assert.match(attendanceApiSrc, /23,\s*59,\s*59,\s*999/);
  assert.match(leaveApiSrc, /searchParams\.get\("blockId"\)/);
});

test("Hostel layout stability, schema-unavailable guards, and Transport UI/sidebar fixes stay intact", () => {
  const root = process.cwd();
  const storeSrc = fs.readFileSync(path.join(root, "lib/store.tsx"), "utf8");
  const buildingsSrc = fs.readFileSync(path.join(root, "app/admin/hostel/blocks/BuildingsContent.tsx"), "utf8");
  const attendanceSrc = fs.readFileSync(path.join(root, "app/admin/hostel/attendance/AttendanceContent.tsx"), "utf8");
  const leaveSrc = fs.readFileSync(path.join(root, "app/admin/hostel/leave/LeaveContent.tsx"), "utf8");
  const maintSrc = fs.readFileSync(path.join(root, "app/admin/hostel/maintenance/MaintenanceContent.tsx"), "utf8");
  const sidebarSrc = fs.readFileSync(path.join(root, "components/layout/AdminSidebar.tsx"), "utf8");
  const transportSrc = fs.readFileSync(path.join(root, "app/admin/transport/page.tsx"), "utf8");

  // Store prevents background focus refreshes from resetting AdminLayout gate into loading
  assert.match(storeSrc, /hasResolvedProfileRef/);
  assert.match(storeSrc, /profileFetchInFlightRef/);
  assert.match(storeSrc, /if \(!hasResolvedProfileRef\.current \|\| force\)/);

  // StrictMode filter-key deduplication and unavailable vs empty states
  assert.match(attendanceSrc, /loadedFilterKeyRef/);
  assert.match(leaveSrc, /loadedFilterKeyRef/);
  assert.match(buildingsSrc, /Buildings & Rooms Unavailable/);
  assert.match(attendanceSrc, /Hostel Attendance Unavailable/);
  assert.match(leaveSrc, /Hostel Leave Management Unavailable/);
  assert.match(maintSrc, /Hostel Maintenance Unavailable/);
  assert.match(attendanceSrc, /schemaUnavailable \|\| \(loadError && attendance\.length === 0\) \? "—"/);

  // Shared unavailable component prevents duplicated top-banner + panel errors
  const unavailableSrc = fs.readFileSync(path.join(root, "components/hostel/HostelUnavailableState.tsx"), "utf8");
  const managementSrc = fs.readFileSync(path.join(root, "app/admin/hostel/InstitutionHostelManagementContent.tsx"), "utf8");
  const wardenPanelSrc = fs.readFileSync(path.join(root, "components/admin/WardenAssignmentPanel.tsx"), "utf8");
  const layoutSrc = fs.readFileSync(path.join(root, "components/layout/AdminLayout.tsx"), "utf8");
  assert.match(unavailableSrc, /export function HostelUnavailableState/);
  assert.match(buildingsSrc, /blockError && !isBuildingsUnavailable/);
  assert.match(attendanceSrc, /loadError && !schemaUnavailable && attendance\.length > 0/);
  assert.match(leaveSrc, /loadError && !schemaUnavailable && requests\.length > 0/);
  assert.match(maintSrc, /loadError && !schemaUnavailable && tickets\.length > 0/);
  assert.equal(buildingsSrc.includes("Create First Block"), true);
  assert.match(buildingsSrc, /canManageBlocks =[\s\S]*!schemaUnavailable/);

  // Department Team naming and non-contradictory unavailable state
  assert.match(managementSrc, /label:\s*"Department Team"/);
  assert.match(wardenPanelSrc, /Department Team &amp; Warden Management/);
  assert.match(wardenPanelSrc, /!infrastructureReady \? \(\s*<HostelUnavailableState/);
  assert.match(wardenPanelSrc, /Block Assignment Unavailable/);

  // Hostel summary cards, Overview unavailable states, and tab/scroll navigation stability
  assert.match(managementSrc, /value:\s*infraUnavailable \? "—" : stats\.totalBlocks/);
  assert.match(managementSrc, /value:\s*infraUnavailable \? "—" : stats\.totalRooms/);
  assert.match(managementSrc, /value:\s*infraUnavailable \? "—" : stats\.occupiedBeds/);
  assert.match(managementSrc, /Building Occupancy Unavailable/);
  assert.match(managementSrc, /bringWorkspaceIntoView/);
  assert.match(managementSrc, /window\.history\.pushState/);
  assert.match(managementSrc, /addEventListener\("popstate"/);
  assert.match(layoutSrc, /mainScrollRef\.current/);

  // Transport duplicate link removed from Campus Services while keeping Transport Manager
  assert.equal(sidebarSrc.includes('{ href: "/admin/transport", label: "Transport"'), false);
  assert.match(sidebarSrc, /<span>Transport Manager<\/span>/);

  // Transport page uses interactive summary cards with live computed metrics
  assert.equal(transportSrc.includes("6 Routes"), false);
  assert.equal(transportSrc.includes("8 Buses"), false);
  assert.equal(transportSrc.includes("98.4%"), false);
  assert.match(transportSrc, /InteractiveSummaryCard/);
  assert.match(transportSrc, /label="Active Routes"/);
  assert.match(transportSrc, /label="Fleet Vehicles"/);
  assert.match(transportSrc, /label="Commuting Scholars"/);
  assert.match(transportSrc, /label="On-Time Score"/);
});
