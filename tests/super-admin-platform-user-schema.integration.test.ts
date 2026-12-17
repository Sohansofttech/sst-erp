import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const TARGET_ID = "00000000-0000-4000-8000-000000000002";
const ACTOR_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_ID = "00000000-0000-4000-8000-000000000003";

async function createIsolatedUserSchema() {
  const database = new PGlite();
  await database.exec(`
    CREATE TYPE "PlatformRole" AS ENUM ('NONE', 'SUPER_ADMIN');
    CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'LOCKED');
    CREATE TABLE public.users (
      id text PRIMARY KEY,
      email text NOT NULL UNIQUE,
      status text DEFAULT 'ACTIVE',
      "platformRole" text DEFAULT 'NONE',
      role text NOT NULL DEFAULT 'ADMIN',
      "institutionId" text
    );
    CREATE TABLE public."User" (
      id uuid PRIMARY KEY,
      email text NOT NULL UNIQUE,
      status "UserStatus" NOT NULL DEFAULT 'ACTIVE',
      "platformRole" "PlatformRole" NOT NULL DEFAULT 'NONE'
    );
    CREATE TABLE public."InstitutionMembership" (
      id uuid PRIMARY KEY,
      "userId" uuid NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE
    );
    CREATE TABLE public."AuditLog" (
      id uuid PRIMARY KEY,
      "userId" uuid REFERENCES public."User"(id) ON DELETE SET NULL
    );
    INSERT INTO public."User" (id, email, "platformRole") VALUES
      ('${ACTOR_ID}', 'actor@example.test', 'SUPER_ADMIN'),
      ('${TARGET_ID}', 'target@example.test', 'SUPER_ADMIN'),
      ('${OTHER_ID}', 'other@example.test', 'SUPER_ADMIN');
    INSERT INTO public.users (id, email, "platformRole") VALUES
      ('${ACTOR_ID}', 'actor@example.test', 'SUPER_ADMIN'),
      ('${TARGET_ID}', 'target@example.test', 'SUPER_ADMIN'),
      ('${OTHER_ID}', 'other@example.test', 'SUPER_ADMIN');
  `);
  return database;
}

test("isolated PostgreSQL reproduces 42883 and accepts text-typed application role updates", async () => {
  const database = await createIsolatedUserSchema();
  try {
    await assert.rejects(
      database.query(`SELECT id FROM public.users WHERE "platformRole" = 'SUPER_ADMIN'::"PlatformRole"`),
      (error: unknown) => typeof error === "object" && error !== null && "code" in error && error.code === "42883",
    );

    await database.query(`UPDATE public.users SET "platformRole" = $1 WHERE id = $2`, ["NONE", TARGET_ID]);
    await database.query(`UPDATE public.users SET status = $1 WHERE id = $2`, ["LOCKED", TARGET_ID]);
    const target = await database.query<{ platformRole: string; status: string }>(
      `SELECT "platformRole", status FROM public.users WHERE id = $1`, [TARGET_ID],
    );
    const other = await database.query<{ platformRole: string }>(
      `SELECT "platformRole" FROM public.users WHERE id = $1`, [OTHER_ID],
    );

    assert.deepEqual(target.rows[0], { platformRole: "NONE", status: "LOCKED" });
    assert.equal(other.rows[0]?.platformRole, "SUPER_ADMIN");
  } finally {
    await database.close();
  }
});

test("isolated account removal retains shared application identity and FK history and scopes eligible deletion by ID", async () => {
  const database = await createIsolatedUserSchema();
  try {
    await database.exec(`
      INSERT INTO public."InstitutionMembership" (id, "userId") VALUES
        ('10000000-0000-4000-8000-000000000001', '${TARGET_ID}');
      INSERT INTO public."AuditLog" (id, "userId") VALUES
        ('20000000-0000-4000-8000-000000000001', '${TARGET_ID}');
    `);

    await database.exec("BEGIN");
    await database.query(`UPDATE public."User" SET "platformRole" = 'NONE' WHERE id = $1`, [TARGET_ID]);
    await database.query(`UPDATE public.users SET "platformRole" = 'NONE' WHERE id = $1`, [TARGET_ID]);
    await database.exec("COMMIT");

    const preserved = await database.query<{ platform_role: string; memberships: number; audits: number; app_identity: number }>(`
      SELECT p."platformRole"::text AS platform_role,
        (SELECT count(*)::int FROM public."InstitutionMembership" WHERE "userId" = p.id) AS memberships,
        (SELECT count(*)::int FROM public."AuditLog" WHERE "userId" = p.id) AS audits,
        (SELECT count(*)::int FROM public.users WHERE id = p.id::text) AS app_identity
      FROM public."User" p WHERE p.id = $1
    `, [TARGET_ID]);
    assert.deepEqual(preserved.rows[0], { platform_role: "NONE", memberships: 1, audits: 1, app_identity: 1 });

    await database.exec("BEGIN");
    await database.query(`DELETE FROM public."User" WHERE id = $1`, [OTHER_ID]);
    await database.exec("COMMIT");
    const counts = await database.query<{ target: number; other_platform: number; other_app_identity: number }>(`
      SELECT
        (SELECT count(*)::int FROM public."User" WHERE id = $1) AS target,
        (SELECT count(*)::int FROM public."User" WHERE id = $2) AS other_platform,
        (SELECT count(*)::int FROM public.users WHERE id = $3) AS other_app_identity
    `, [TARGET_ID, OTHER_ID, OTHER_ID]);
    assert.deepEqual(counts.rows[0], { target: 1, other_platform: 0, other_app_identity: 1 });
  } finally {
    await database.close();
  }
});
