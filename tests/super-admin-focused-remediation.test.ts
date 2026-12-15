import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getSuperAdminSupportReturnPath, redirectToSuperAdminAfterSupportExit } from "../lib/super-admin/support-access-return";
import { isInternalTestSubscriptionPlan } from "../lib/subscriptions/plan-availability";
import { buildSubscriptionPlanMetrics } from "../lib/super-admin/subscription-distribution";

test("support access exit redirects POST to an allowlisted GET destination with institution context", () => {
  const institutionId = "8b20714f-1d72-4e20-8a35-878556065e5d";
  const response = redirectToSuperAdminAfterSupportExit(
    "https://erp.example.test/api/super-admin/support-access/exit",
    institutionId,
  );

  assert.equal(response.status, 303);
  assert.equal(new URL(response.headers.get("location")!).pathname, `/super-admin/institutions/${institutionId}`);
  assert.equal(getSuperAdminSupportReturnPath("https://attacker.example/"), "/super-admin/institutions");
});

test("internal Aarohan test plans are recognized while standard catalogue plans remain available", () => {
  assert.equal(isInternalTestSubscriptionPlan({ code: "AIT2026", name: "Aarohan Institute of Technology (TEST)" }), true);
  assert.equal(isInternalTestSubscriptionPlan({ code: "AIT2027", name: "Aarohan Institute of Technology (TEST)" }), true);
  assert.equal(isInternalTestSubscriptionPlan({ code: "OTHER", name: "Arohan Institute of Technology (TEST)" }), false);
  assert.equal(isInternalTestSubscriptionPlan({ code: "STANDARD", name: "Standard" }), false);
  assert.equal(isInternalTestSubscriptionPlan({ code: "PREMIUM", name: "Premium" }), false);
  assert.equal(isInternalTestSubscriptionPlan({ code: "FREE_TRIAL", name: "Trial" }), false);
});

test("test institution plans are omitted from analytics while genuine plan metrics stay intact", () => {
  const metrics = buildSubscriptionPlanMetrics(
    [
      { id: "test", code: "AIT2026", name: "Aarohan Institute of Technology (TEST)" },
      { id: "trial", code: "FREE_TRIAL", name: "Free Trial" },
      { id: "basic", code: "BASIC", name: "Basic" },
    ],
    [
      { planId: "test", _count: { _all: 0 } },
      { planId: "trial", _count: { _all: 2 } },
      { planId: "basic", _count: { _all: 4 } },
    ],
  );

  assert.deepEqual(metrics.map(({ label, value }) => ({ label, value })), [
    { label: "Trial", value: 2 },
    { label: "Basic", value: 4 },
  ]);
});

test("security control centre renders six consistently sized KPI cards on a responsive security grid", () => {
  const component = readFileSync("components/super-admin/security-control-centre.tsx", "utf8");
  const styles = readFileSync("app/super-admin/super-admin.css", "utf8");
  const globalStyles = readFileSync("app/globals.css", "utf8");
  assert.equal((component.match(/className="sa-security-kpi"/g) ?? []).length, 6);
  assert.match(styles, /\.sa-security-page \.sa-security-kpi-grid \{ grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(styles, /\.sa-security-page \.sa-security-kpi \{[^}]*height:152px;[^}]*border-radius:14px !important/);
  assert.match(globalStyles, /button:not\(\[data-slot="button"\]\):not\(\[data-button-style="preserve"\]\):not\(\.sa-security-kpi\)/);
  assert.match(styles, /\.sa-security-kpi \.sa-stat-label \{[^}]*max-width:calc\(100% - 42px\);/);
  assert.match(styles, /@media\(max-width:900px\)[\s\S]*\.sa-security-kpi-grid \{ grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(styles, /@media\(max-width:560px\)[\s\S]*\.sa-security-kpi-grid \{ grid-template-columns:minmax\(0,1fr\)/);
  assert.match(styles, /\.sa-security-kpi \.sa-stat-top \{ box-sizing:border-box; display:flex; width:100%; max-width:100%; min-width:0; min-height:32px; align-items:flex-start; justify-content:space-between/);
  assert.match(styles, /\.sa-security-kpi \.sa-stat-note \{ display:-webkit-box;[\s\S]*-webkit-line-clamp:2/);
});
