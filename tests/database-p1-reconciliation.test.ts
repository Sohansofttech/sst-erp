import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { resolvePrismaDatasourceUrl } from "@/lib/db/prisma-migration-url";

const root = process.cwd();

test("DB-006: Subject.course relation uses onDelete: Restrict instead of SetNull on required institutionId", () => {
  const schema = fs.readFileSync(path.join(root, "prisma/schema.prisma"), "utf8");
  const subjectBlockMatch = schema.match(/model Subject \{[\s\S]*?\n\}/);
  assert.ok(subjectBlockMatch, "Subject model must exist in prisma/schema.prisma");
  assert.match(
    subjectBlockMatch[0],
    /course\s+Course\?\s+@relation\(fields:\s*\[courseId,\s*institutionId\],\s*references:\s*\[id,\s*institutionId\],\s*onDelete:\s*Restrict\)/
  );
  assert.doesNotMatch(
    subjectBlockMatch[0],
    /course\s+Course\?[\s\S]*?onDelete:\s*SetNull/
  );
});

test("Phase 4 prerequisites: resolvePrismaDatasourceUrl rejects pooler port 6543, pgbouncer=true, and missing DIRECT_MIGRATION_URL in production", () => {
  assert.throws(
    () =>
      resolvePrismaDatasourceUrl(
        {
          NODE_ENV: "production",
          DATABASE_URL: "postgresql://postgres:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres",
        },
        ["node", "prisma", "migrate", "deploy"]
      ),
    /DIRECT_MIGRATION_URL is required/
  );

  assert.throws(
    () =>
      resolvePrismaDatasourceUrl(
        {
          NODE_ENV: "production",
          DIRECT_MIGRATION_URL: "postgresql://postgres:secret@db.example.supabase.co:6543/postgres",
        },
        ["node", "prisma", "migrate", "deploy"]
      ),
    /port 6543/
  );

  assert.throws(
    () =>
      resolvePrismaDatasourceUrl(
        {
          NODE_ENV: "production",
          DIRECT_MIGRATION_URL: "postgresql://postgres:secret@db.example.supabase.co:5432/postgres?pgbouncer=true",
        },
        ["node", "prisma", "migrate", "deploy"]
      ),
    /pgbouncer=true/
  );

  const validDirect = resolvePrismaDatasourceUrl(
    {
      NODE_ENV: "production",
      DIRECT_MIGRATION_URL: "postgresql://postgres:secret@db.example.supabase.co:5432/postgres",
    },
    ["node", "prisma", "migrate", "deploy"]
  );
  assert.match(validDirect, /:5432\/postgres$/);
});

test("Phase 2 SQL proposal remains proposal-only and guards against blind TEXT-to-UUID casts", () => {
  const proposal = fs.readFileSync(
    path.join(root, "docs/DATABASE_P1_SQL_MIGRATION_PROPOSAL.md"),
    "utf8"
  );
  assert.match(proposal, /STATUS:\s*PROPOSAL ONLY/i);
  assert.doesNotMatch(proposal, /ALTER TABLE[\s\S]*TYPE\s+uuid/i);
});
