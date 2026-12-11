import assert from "node:assert/strict";
import test from "node:test";
import { getVisibleHostelTabs } from "../app/admin/hostel/HostelDashboardContent";

test("only full Institution Admin roles can see Warden Team controls", () => {
  assert.ok(getVisibleHostelTabs("INSTITUTION_ADMIN").includes("team"));
  assert.ok(getVisibleHostelTabs("ADMIN").includes("team"));
  assert.equal(getVisibleHostelTabs("HOSTEL_WARDEN").includes("team"), false);
  assert.equal(getVisibleHostelTabs("ACCOUNTANT").includes("team"), false);
});
