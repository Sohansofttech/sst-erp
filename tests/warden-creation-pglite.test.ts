import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import {
  POST as postWarden,
  PUT as putWarden,
} from "../app/api/admin/hostel/wardens/route";

async function seedWardenTenant(tag: string) {
  const institutionId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const platformUserId = crypto.randomUUID();
  const roleId = crypto.randomUUID();
  const divisionId = crypto.randomUUID();
  const blockId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const suffix = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const email = `warden.admin.${suffix.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;
  let createdPlanId: string | null = null;
  const createdUserEmails: string[] = [];

  const cleanup = async () => {
    await db.auditLog.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.hostelBlock.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.teacher.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.staff.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.divisionMembership.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.membershipRole.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionMembership.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.role.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionDivision.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionSubscription.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.user.deleteMany({ where: { institutionId } }).catch(() => {});
    if (createdUserEmails.length > 0) {
      await db.platformUser
        .deleteMany({ where: { email: { in: createdUserEmails } } })
        .catch(() => {});
    }
    await db.platformUser.deleteMany({ where: { id: platformUserId } }).catch(() => {});
    await db.platformInstitution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    await db.institution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    if (createdPlanId) {
      await db.subscriptionPlan.deleteMany({ where: { id: createdPlanId } }).catch(() => {});
    }
  };

  try {
    const code = `WRD${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
    await db.institution.create({
      data: {
        id: institutionId,
        name: `Synth Warden Institute ${tag}`,
        code,
        type: "COLLEGE",
        status: "ACTIVE",
      },
    });
    await db.platformInstitution.create({
      data: {
        id: institutionId,
        name: `Synth Warden Institute ${tag}`,
        code,
        slug: `synth-wrd-${suffix.toLowerCase()}`,
        type: "COLLEGE",
        status: "ACTIVE",
      },
    });

    let plan = await db.subscriptionPlan.findFirst({ select: { id: true } });
    if (!plan) {
      createdPlanId = crypto.randomUUID();
      plan = await db.subscriptionPlan.create({
        data: { id: createdPlanId, code: `WRD-PLAN-${suffix}`, name: "Test Plan", price: 0 },
        select: { id: true },
      });
    }

    await db.institutionSubscription.create({
      data: {
        id: subscriptionId,
        institutionId,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86400000),
        endsAt: new Date(Date.now() + 365 * 86400000),
      },
    });

    await db.institutionDivision.create({
      data: {
        id: divisionId,
        institutionId,
        name: "College Division",
        code: `DIV-${tag}`,
        slug: `div-${tag.toLowerCase()}`,
        type: "COLLEGE",
        status: "ACTIVE",
        isDefault: true,
      },
    });

    await db.user.create({
      data: {
        id: userId,
        institutionId,
        email,
        passwordHash,
        fullName: `Warden Admin ${tag}`,
        role: "ADMIN",
        isActive: true,
        status: "ACTIVE",
      },
    });

    await db.platformUser.create({
      data: { id: platformUserId, email, name: `Warden Admin ${tag}`, status: "ACTIVE" },
    });

    await db.role.create({
      data: {
        id: roleId,
        institutionId,
        name: "Institution Admin",
        code: "INSTITUTION_ADMIN",
        isSystem: true,
      },
    });

    const membership = await db.institutionMembership.create({
      data: { institutionId, userId: platformUserId, status: "ACTIVE" },
    });
    await db.membershipRole.create({
      data: { institutionId, membershipId: membership.id, roleId },
    });

    const block = await db.hostelBlock.create({
      data: {
        id: blockId,
        institutionId,
        name: `Block ${tag}`,
        type: "BOYS",
      },
    });

    const token = await signToken({
      id: userId,
      userId,
      email,
      name: `Warden Admin ${tag}`,
      role: "ADMIN",
      institutionId,
      passwordSig: computePasswordSignature(passwordHash),
    } as any);

    const makePost = (body: unknown) =>
      new NextRequest(new URL("http://localhost:3000/api/admin/hostel/wardens"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          cookie: `${AUTH_COOKIE_NAME}=${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });

    const makePut = (body: unknown) =>
      new NextRequest(new URL("http://localhost:3000/api/admin/hostel/wardens"), {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          cookie: `${AUTH_COOKIE_NAME}=${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });

    return {
      institutionId,
      divisionId,
      blockId: block.id,
      createdUserEmails,
      makePost,
      makePut,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

test("H-2 PGlite integration: unauthenticated POST /api/admin/hostel/wardens returns 401", async () => {
  const req = new NextRequest(new URL("http://localhost:3000/api/admin/hostel/wardens"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fullName: "Unauth Warden", email: "unauth@synth.local" }),
  });
  const res = await postWarden(req);
  assert.equal(res.status, 401);
});

test("H-2 PGlite integration: creates warden with valid DivisionMembership roleId, no Teacher row, assigns block, and handles duplicates & tenant isolation", async () => {
  const tenantA = await seedWardenTenant("WA");
  const tenantB = await seedWardenTenant("WB");

  try {
    const wardenEmail = `hostel.warden.${Date.now()}@synth.local`;
    tenantA.createdUserEmails.push(wardenEmail);

    const createRes = await postWarden(
      tenantA.makePost({
        fullName: "Ramesh Kulkarni",
        email: wardenEmail,
        phone: "9876543210",
      })
    );
    const createJson = await createRes.json();
    assert.equal(
      createRes.status,
      200,
      `Expected warden creation 200, got ${createRes.status}: ${createJson?.error || ""}`
    );
    assert.equal(createJson.success, true);

    const createdUserId = createJson.data?.id;
    assert.ok(createdUserId, "Created warden user id must be returned");

    // Verify Role & DivisionMembership use valid roleId without creating Teacher record
    const wardenRole = await db.role.findFirst({
      where: { institutionId: tenantA.institutionId, code: "HOSTEL_WARDEN" },
    });
    assert.ok(wardenRole, "HOSTEL_WARDEN role must exist for the institution");

    const divMembership = await db.divisionMembership.findFirst({
      where: {
        institutionId: tenantA.institutionId,
        userId: createdUserId,
        divisionId: tenantA.divisionId,
      },
    });
    assert.ok(divMembership, "DivisionMembership must be created for the warden");
    assert.equal(divMembership?.roleId, wardenRole.id);
    assert.equal(divMembership?.status, "ACTIVE");

    const unintendedTeacher = await db.teacher.findFirst({
      where: { institutionId: tenantA.institutionId, userId: createdUserId },
    });
    assert.equal(
      unintendedTeacher,
      null,
      "Creating a hostel warden must NOT create a Teacher profile record"
    );

    // Activate warden user (simulating password setup completion) and assign to tenantA's block via PUT
    await db.user.update({
      where: { id: createdUserId },
      data: { isActive: true, status: "ACTIVE" },
    });
    const assignRes = await putWarden(
      tenantA.makePut({ blockId: tenantA.blockId, wardenUserId: createdUserId })
    );
    assert.equal(assignRes.status, 200);
    const assignedBlock = await db.hostelBlock.findUnique({
      where: { id: tenantA.blockId },
    });
    assert.equal(assignedBlock?.wardenUserId, createdUserId);

    // Duplicate email returns clean 4xx error instead of generic 500
    const dupRes = await postWarden(
      tenantA.makePost({
        fullName: "Duplicate Warden",
        email: wardenEmail,
      })
    );
    const dupJson = await dupRes.json();
    assert.ok(dupRes.status >= 400 && dupRes.status < 500, `Expected 4xx, got ${dupRes.status}`);
    assert.ok(
      typeof dupJson?.error === "string" &&
        !dupJson.error.includes("An unexpected error occurred"),
      "Duplicate email must surface a specific safe error"
    );

    // Cross-institution block cannot be assigned by tenantA
    const crossRes = await putWarden(
      tenantA.makePut({
        blockId: tenantB.blockId,
        wardenUserId: createdUserId,
      })
    );
    const tenantBBlock = await db.hostelBlock.findUnique({ where: { id: tenantB.blockId } });
    assert.equal(tenantBBlock?.wardenUserId, null, "Tenant B block must remain unassigned");
    assert.equal(crossRes.status, 404);
  } finally {
    await tenantA.cleanup();
    await tenantB.cleanup();
  }
});
