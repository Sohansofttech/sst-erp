import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import Module from "node:module";

// The provisioning service transitively imports `server-only` (via
// @/lib/super-admin/prisma). That package throws outside a React server
// context, so no-op it for this node:test run before importing the service.
const origLoad = (Module as any)._load;
(Module as any)._load = function (request: string, parent: any, isMain: boolean) {
  if (request === "server-only") return {};
  return origLoad.call(this, request, parent, isMain);
};

const { compensateFailedProvisioning } = require("../lib/services/institution-provisioning.service") as typeof import("../lib/services/institution-provisioning.service");

const INST = "44444444-4444-4444-8444-444444444444";

function mockDb(impl: { executeRaw?: any; delete?: any }) {
  const g = global as any;
  const hadPrisma = Object.prototype.hasOwnProperty.call(g, "prisma");
  const prevPrisma = g.prisma;
  const deleteFn = impl.delete ?? (async () => ({}));
  g.prisma = {
    $executeRaw: impl.executeRaw ?? (async () => 1),
    platformInstitution: { delete: deleteFn },
  };
  // The service resolves the platform client through the lazy SUPER_ADMIN role
  // proxy (lib/super-admin/prisma). Install a mock role client and matching
  // config fingerprint so the platform delete is intercepted without a real
  // database connection.
  const hadRoleClient = Object.prototype.hasOwnProperty.call(g.rolePrismaClients ?? {}, "SUPER_ADMIN");
  const prevRoleClient = g.rolePrismaClients?.SUPER_ADMIN;
  const hadFingerprint = Object.prototype.hasOwnProperty.call(g.roleDbConfigFingerprints ?? {}, "SUPER_ADMIN");
  const prevFingerprint = g.roleDbConfigFingerprints?.SUPER_ADMIN;
  const hadEnv = Object.prototype.hasOwnProperty.call(process.env, "SUPER_ADMIN_DATABASE_URL");
  const prevEnv = process.env.SUPER_ADMIN_DATABASE_URL;
  if (!g.rolePrismaClients) g.rolePrismaClients = {};
  if (!g.roleDbConfigFingerprints) g.roleDbConfigFingerprints = {};
  // getRoleDb() validates the role env var and fingerprint before consulting the client cache.
  const mockUrl = process.env.SUPER_ADMIN_DATABASE_URL || "postgresql://mock:mock@localhost:5432/mock";
  process.env.SUPER_ADMIN_DATABASE_URL = mockUrl;
  g.roleDbConfigFingerprints.SUPER_ADMIN = createHash("sha256").update(mockUrl).digest("hex");
  g.rolePrismaClients.SUPER_ADMIN = {
    platformInstitution: { delete: deleteFn },
  };
  return () => {
    if (hadPrisma) g.prisma = prevPrisma;
    else delete g.prisma;
    if (hadRoleClient) g.rolePrismaClients.SUPER_ADMIN = prevRoleClient;
    else delete g.rolePrismaClients.SUPER_ADMIN;
    if (hadFingerprint) g.roleDbConfigFingerprints.SUPER_ADMIN = prevFingerprint;
    else delete g.roleDbConfigFingerprints.SUPER_ADMIN;
    if (hadEnv) process.env.SUPER_ADMIN_DATABASE_URL = prevEnv;
    else delete process.env.SUPER_ADMIN_DATABASE_URL;
  };
}

test("compensation removes app-db row and platform institution (scoped id)", async () => {
  let deletedAppId: any = null;
  let deletedPlatformId: any = null;
  const restore = mockDb({
    executeRaw: async (strings: TemplateStringsArray, ...vals: any[]) => {
      // Tagged template: the institution id is the interpolated value.
      deletedAppId = vals[0];
      assert.ok(strings.join("").includes("DELETE FROM institutions"));
      return 1;
    },
    delete: async ({ where }: any) => {
      deletedPlatformId = where.id;
      return {};
    },
  });
  try {
    const res = await compensateFailedProvisioning(INST);
    assert.equal(res.appRowRemoved, true);
    assert.equal(res.platformRemoved, true);
    assert.equal(res.errors.length, 0);
    assert.equal(deletedAppId, INST);
    assert.equal(deletedPlatformId, INST);
  } finally {
    restore();
  }
});

test("app-db cleanup failure is reported and does not block platform cleanup", async () => {
  let platformDeleted = false;
  const restore = mockDb({
    executeRaw: async () => {
      throw new Error("app db down");
    },
    delete: async () => {
      platformDeleted = true;
      return {};
    },
  });
  try {
    const res = await compensateFailedProvisioning(INST);
    assert.equal(res.appRowRemoved, false);
    assert.equal(res.platformRemoved, true);
    assert.equal(platformDeleted, true);
    assert.ok(res.errors.some((e) => e.includes("app-db")));
  } finally {
    restore();
  }
});

test("platform cleanup failure is surfaced (incomplete cleanup)", async () => {
  const restore = mockDb({
    executeRaw: async () => 1,
    delete: async () => {
      throw new Error("platform delete failed");
    },
  });
  try {
    const res = await compensateFailedProvisioning(INST);
    assert.equal(res.appRowRemoved, true);
    assert.equal(res.platformRemoved, false);
    assert.ok(res.errors.some((e) => e.includes("platform")));
  } finally {
    restore();
  }
});

test("compensation never throws even if both steps fail", async () => {
  const restore = mockDb({
    executeRaw: async () => {
      throw new Error("app down");
    },
    delete: async () => {
      throw new Error("platform down");
    },
  });
  try {
    const res = await compensateFailedProvisioning(INST);
    assert.equal(res.appRowRemoved, false);
    assert.equal(res.platformRemoved, false);
    assert.equal(res.errors.length, 2);
  } finally {
    restore();
  }
});