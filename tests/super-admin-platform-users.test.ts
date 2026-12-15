import assert from "node:assert/strict";
import { test } from "node:test";
import { getManagedPlatformAdmins, primaryPlatformAdminEmail } from "../lib/super-admin/platform-users";
import { isSuperAdminNavigationItemActive, superAdminNavigation } from "../components/super-admin/navigation-items";

test("platform-user management keeps the retained admin by email and includes only accounts invited through this page", async () => {
  const previousClients = globalThis.rolePrismaClients;
  const previousUrl = process.env.SUPER_ADMIN_DATABASE_URL;
  let where: { OR: Array<{ email?: unknown; id?: unknown }> } | undefined;
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    name: "DarshanThejomaya M",
    email: primaryPlatformAdminEmail,
    platformRole: "SUPER_ADMIN",
    status: "ACTIVE",
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
  };
  const client = {
    platformAuditLog: {
      findMany: async () => [],
    },
    platformUser: {
      findMany: async (args: { where: { OR: Array<{ email?: unknown; id?: unknown }> } }) => {
        where = args.where;
        return [user];
      },
    },
  };
  Object.defineProperty(globalThis, "rolePrismaClients", { configurable: true, writable: true, value: { SUPER_ADMIN: client } });
  process.env.SUPER_ADMIN_DATABASE_URL = "postgresql://localhost/test";
  try {
    assert.deepEqual(await getManagedPlatformAdmins(), [user]);
    assert.ok(where);
    assert.deepEqual(where.OR[0], { email: "kiran@junkitout.in" });
    assert.deepEqual(where.OR[1], { id: { in: [] } });
  } finally {
    globalThis.rolePrismaClients = previousClients;
    if (previousUrl === undefined) delete process.env.SUPER_ADMIN_DATABASE_URL;
    else process.env.SUPER_ADMIN_DATABASE_URL = previousUrl;
  }
});

test("platform-user navigation has one visible entry and keeps the legacy route active", () => {
  const entries = superAdminNavigation.filter((item) => item.section === "platform-users");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].href, "/super-admin/platform-users");
  assert.equal(isSuperAdminNavigationItemActive("/super-admin/platform-users", entries[0].href), true);
  assert.equal(isSuperAdminNavigationItemActive("/super-admin/users", entries[0].href), true);
});
