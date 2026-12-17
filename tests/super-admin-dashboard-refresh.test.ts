import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { DASHBOARD_AUTO_REFRESH_INTERVAL_MS, startDashboardRefreshTimer } from "../lib/super-admin/dashboard-refresh-timer";

test("dashboard refresh timer runs every ten minutes, skips hidden tabs and cleans up", () => {
  let callback: (() => void) | undefined;
  let delay = 0;
  let cleared: unknown;
  const scheduler = {
    setInterval: (handler: () => void, milliseconds: number) => {
      callback = handler;
      delay = milliseconds;
      return "timer-id";
    },
    clearInterval: (timer: unknown) => { cleared = timer; },
  } as unknown as Pick<typeof globalThis, "setInterval" | "clearInterval">;
  let visible = false;
  let refreshes = 0;
  const stop = startDashboardRefreshTimer(() => refreshes++, () => visible, scheduler);
  assert.equal(delay, 600_000);
  assert.equal(delay, DASHBOARD_AUTO_REFRESH_INTERVAL_MS);
  callback?.();
  assert.equal(refreshes, 0);
  visible = true;
  callback?.();
  assert.equal(refreshes, 1);
  stop();
  assert.equal(cleared, "timer-id");
});

test("manual and scheduled dashboard refreshes share the live, filter-preserving request", () => {
  const component = readFileSync(resolve(process.cwd(), "components/super-admin/admin-dashboard.tsx"), "utf8");
  const endpoint = readFileSync(resolve(process.cwd(), "app/api/super-admin/dashboard/route.ts"), "utf8");
  assert.match(component, /refreshHandlerRef\.current = refreshDashboard/);
  assert.match(component, /onClick=\{refreshDashboard\}/);
  assert.match(component, /range: activeFilters\.range/);
  assert.match(component, /forceRefresh: true/);
  assert.match(component, /requestInFlightRef\.current/);
  assert.match(endpoint, /getDashboardSummary\(/);
  assert.match(endpoint, /"Cache-Control": "private, no-store"/);
});
